-- Phase 1 foundation: restaurant settings, roles, permissions, employees, audit log.
-- Later phases add their own migrations (menu, orders, kitchen, inventory, expenses).
--
-- Conventions every migration follows:
--   * money = numeric(12,2) in GEL, never float
--   * time  = timestamptz (stored in UTC); shown/grouped in restaurant_settings.timezone
--   * RLS enabled on every table; anon gets nothing
--   * financial/stock rows are never deleted: they get a status (void/cancelled) instead
--   * sensitive tables get the audit trigger

create schema if not exists private;  -- internal helpers, not exposed through the API
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

-------------------------------------------------------------------------------
-- Generic helpers
-------------------------------------------------------------------------------
create function private.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-------------------------------------------------------------------------------
-- Restaurant settings (one row: this system runs one restaurant for now)
-------------------------------------------------------------------------------
create table public.restaurant_settings (
  id             smallint primary key default 1 check (id = 1),
  name           text not null default 'Restaurant' check (length(trim(name)) between 1 and 120),
  timezone       text not null default 'Asia/Tbilisi',
  currency       char(3) not null default 'GEL' check (currency = 'GEL'),
  default_locale text not null default 'ka' check (default_locale in ('ka', 'en')),
  updated_at     timestamptz not null default now()
);

create function private.validate_settings() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = new.timezone) then
    raise exception 'Unknown timezone: %', new.timezone using errcode = '22023';
  end if;
  return new;
end $$;

create trigger validate_settings before insert or update on public.restaurant_settings
  for each row execute function private.validate_settings();
create trigger touch_updated_at before update on public.restaurant_settings
  for each row execute function private.touch_updated_at();

insert into public.restaurant_settings default values;

-------------------------------------------------------------------------------
-- Roles and permissions
-------------------------------------------------------------------------------
create table public.roles (
  id      text primary key,
  name_en text not null,
  name_ka text not null,
  rank    smallint not null unique  -- higher = more authority; you can only manage people below you
);

create table public.permissions (
  id          text primary key,  -- 'area.action'
  description text not null
);

create table public.role_permissions (
  role_id       text not null references public.roles (id) on delete cascade,
  permission_id text not null references public.permissions (id) on delete cascade,
  primary key (role_id, permission_id)
);

insert into public.roles (id, name_en, name_ka, rank) values
  ('owner',   'Owner',            'მფლობელი',         100),
  ('admin',   'Administrator',    'ადმინისტრატორი',    80),
  ('manager', 'Manager',          'მენეჯერი',          60),
  ('cashier', 'Cashier',          'მოლარე',            40),
  ('waiter',  'Waiter',           'მიმტანი',           30),
  ('kitchen', 'Kitchen employee', 'სამზარეულოს თანამშრომელი', 20);

insert into public.permissions (id, description) values
  ('dashboard.view',     'See the owner/manager dashboard'),
  ('reports.view',       'See financial and sales reports'),
  ('employees.view',     'See the employee list'),
  ('employees.manage',   'Create employees, change roles and permissions, deactivate'),
  ('settings.manage',    'Change restaurant settings'),
  ('audit.view',         'Read the audit log'),
  ('menu.manage',        'Edit categories, products, prices'),
  ('tables.manage',      'Edit restaurant tables and floor plan'),
  ('orders.create',      'Open orders and add items'),
  ('orders.view_all',    'See orders created by other employees'),
  ('orders.transfer',    'Move or merge orders between tables'),
  ('orders.discount',    'Apply discounts'),
  ('orders.void',        'Cancel/void orders or sent items'),
  ('payments.take',      'Record cash and card payments, close orders'),
  ('payments.refund',    'Refund or reverse payments'),
  ('kitchen.view',       'Use the kitchen display'),
  ('inventory.view',     'See stock levels'),
  ('inventory.manage',   'Purchases, stock movements, stock counts, recipes'),
  ('expenses.view',      'See expenses'),
  ('expenses.manage',    'Register expenses'),
  ('shifts.manage',      'Manage shifts and attendance');

insert into public.role_permissions (role_id, permission_id)
select 'owner', id from public.permissions
union all
select 'admin', id from public.permissions
union all
select 'manager', unnest(array[
  'dashboard.view','reports.view','employees.view','audit.view','menu.manage','tables.manage',
  'orders.create','orders.view_all','orders.transfer','orders.discount','orders.void',
  'payments.take','payments.refund','kitchen.view','inventory.view','inventory.manage',
  'expenses.view','expenses.manage','shifts.manage'])
union all
select 'cashier', unnest(array['orders.create','orders.view_all','orders.transfer','payments.take'])
union all
select 'waiter', unnest(array['orders.create','orders.transfer'])
union all
select 'kitchen', unnest(array['kitchen.view']);

-------------------------------------------------------------------------------
-- Employees (one row per login; login itself lives in Supabase auth.users)
-------------------------------------------------------------------------------
create table public.employees (
  id               uuid primary key references auth.users (id) on delete restrict,
  full_name        text not null check (length(trim(full_name)) between 1 and 120),
  role_id          text not null references public.roles (id),
  phone            text check (phone ~ '^[0-9 +()-]{5,20}$'),
  preferred_locale text not null default 'ka' check (preferred_locale in ('ka', 'en')),
  is_active        boolean not null default true,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index employees_role_idx on public.employees (role_id);

create trigger touch_updated_at before update on public.employees
  for each row execute function private.touch_updated_at();

-- "Individual permissions": add or remove a single permission for one person on top of their role.
create table public.employee_permission_overrides (
  employee_id   uuid not null references public.employees (id) on delete cascade,
  permission_id text not null references public.permissions (id) on delete cascade,
  granted       boolean not null,
  primary key (employee_id, permission_id)
);

-------------------------------------------------------------------------------
-- Permission checks (used by RLS policies and by the app)
-------------------------------------------------------------------------------
-- security definer: runs with table-owner rights so policies can call it without recursion.
create function public.has_permission(p text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.employees e
    where e.id = auth.uid()
      and e.is_active
      and coalesce(
        (select o.granted from public.employee_permission_overrides o
          where o.employee_id = e.id and o.permission_id = p),
        exists (select 1 from public.role_permissions rp
                 where rp.role_id = e.role_id and rp.permission_id = p)
      )
  )
$$;

-- Everything the signed-in employee may do, for building menus in the app.
create function public.my_permissions() returns setof text
language sql stable security definer set search_path = '' as $$
  select p.id from public.permissions p where public.has_permission(p.id)
$$;

create function private.my_rank() returns smallint
language sql stable security definer set search_path = '' as $$
  select r.rank from public.employees e join public.roles r on r.id = e.role_id
  where e.id = auth.uid() and e.is_active
$$;

create function private.role_rank(role text) returns smallint
language sql stable security definer set search_path = '' as $$
  select rank from public.roles where id = role
$$;

-- Blocks privilege escalation. Applies to signed-in users; server-side/admin
-- operations without a user (auth.uid() is null) are trusted.
--   * nobody changes their own role, active flag or permissions
--   * you can only manage people ranked below you, and only give roles below you
--     (owners may manage anyone, including other owners)
create function private.guard_employee_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  my smallint := private.my_rank();
  owner_rank smallint := private.role_rank('owner');
begin
  if me is null then return new; end if;

  if new.id = me and (tg_op = 'INSERT' or new.role_id <> old.role_id or new.is_active <> old.is_active) then
    raise exception 'You cannot change your own role or status' using errcode = '42501';
  end if;

  if my is distinct from owner_rank and (
       private.role_rank(new.role_id) >= my
       or (tg_op = 'UPDATE' and private.role_rank(old.role_id) >= my)) then
    raise exception 'You can only manage employees below your own role' using errcode = '42501';
  end if;

  if tg_op = 'UPDATE' and new.id <> old.id then
    raise exception 'Employee id cannot change' using errcode = '42501';
  end if;
  return new;
end $$;

create trigger guard_employee_change before insert or update on public.employees
  for each row execute function private.guard_employee_change();

create function private.guard_override_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  r record := case when tg_op = 'DELETE' then old else new end;
  target_rank smallint;
begin
  if me is null then return r; end if;

  if r.employee_id = me then
    raise exception 'You cannot change your own permissions' using errcode = '42501';
  end if;

  select ro.rank into target_rank
  from public.employees e join public.roles ro on ro.id = e.role_id
  where e.id = r.employee_id;

  if private.my_rank() is distinct from private.role_rank('owner') and target_rank >= private.my_rank() then
    raise exception 'You can only manage employees below your own role' using errcode = '42501';
  end if;

  -- you cannot hand out a permission you don't have yourself
  if tg_op <> 'DELETE' and new.granted and not public.has_permission(new.permission_id) then
    raise exception 'You cannot grant a permission you do not have' using errcode = '42501';
  end if;
  return r;
end $$;

create trigger guard_override_change before insert or update or delete on public.employee_permission_overrides
  for each row execute function private.guard_override_change();

-------------------------------------------------------------------------------
-- Audit log (append-only)
-------------------------------------------------------------------------------
create table public.audit_logs (
  id          bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  actor_id    uuid,          -- auth user; null = system/server
  action      text not null, -- insert | update | delete, or a business event like 'order.void'
  entity      text not null, -- table name
  entity_id   text,
  old_data    jsonb,
  new_data    jsonb
);
create index audit_logs_entity_idx on public.audit_logs (entity, entity_id, occurred_at desc);
create index audit_logs_actor_idx on public.audit_logs (actor_id, occurred_at desc);

create function private.block_audit_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Audit log entries cannot be changed or deleted' using errcode = '42501';
end $$;

create trigger block_audit_change before update or delete on public.audit_logs
  for each row execute function private.block_audit_change();
create trigger block_audit_truncate before truncate on public.audit_logs
  for each statement execute function private.block_audit_change();

-- Attach to any table: `... execute function private.audit_row('id_column')`.
create function private.audit_row() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  row_json jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
begin
  insert into public.audit_logs (actor_id, action, entity, entity_id, old_data, new_data)
  values (
    auth.uid(),
    lower(tg_op),
    tg_table_name,
    row_json ->> coalesce(tg_argv[0], 'id'),
    case when tg_op <> 'INSERT' then to_jsonb(old) end,
    case when tg_op <> 'DELETE' then to_jsonb(new) end
  );
  return null;
end $$;

create trigger audit after insert or update or delete on public.employees
  for each row execute function private.audit_row('id');
create trigger audit after insert or update or delete on public.employee_permission_overrides
  for each row execute function private.audit_row('employee_id');
create trigger audit after update on public.restaurant_settings
  for each row execute function private.audit_row('id');

-------------------------------------------------------------------------------
-- Row-level security
-------------------------------------------------------------------------------
alter table public.restaurant_settings           enable row level security;
alter table public.roles                         enable row level security;
alter table public.permissions                   enable row level security;
alter table public.role_permissions              enable row level security;
alter table public.employees                     enable row level security;
alter table public.employee_permission_overrides enable row level security;
alter table public.audit_logs                    enable row level security;

-- Not-signed-in visitors get nothing at all.
revoke all on all tables in schema public from anon;
revoke execute on all functions in schema public from anon, public;
grant execute on function public.has_permission(text), public.my_permissions() to authenticated;

-- Reference data: readable by staff, changed only by migrations.
create policy "staff read settings" on public.restaurant_settings for select to authenticated using (true);
create policy "settings managers update" on public.restaurant_settings for update to authenticated
  using (public.has_permission('settings.manage')) with check (public.has_permission('settings.manage'));
create policy "staff read roles" on public.roles for select to authenticated using (true);
create policy "staff read permissions" on public.permissions for select to authenticated using (true);
create policy "staff read role permissions" on public.role_permissions for select to authenticated using (true);

-- Employees: see yourself; managers see everyone; only employees.manage writes. Never deleted (deactivate).
create policy "read self or with permission" on public.employees for select to authenticated
  using (id = auth.uid() or public.has_permission('employees.view'));
create policy "managers create" on public.employees for insert to authenticated
  with check (public.has_permission('employees.manage'));
create policy "managers update" on public.employees for update to authenticated
  using (public.has_permission('employees.manage')) with check (public.has_permission('employees.manage'));
revoke update, delete, truncate on public.employees from authenticated;
grant update (full_name, role_id, phone, preferred_locale, is_active) on public.employees to authenticated;

create policy "read own or with permission" on public.employee_permission_overrides for select to authenticated
  using (employee_id = auth.uid() or public.has_permission('employees.view'));
create policy "managers write" on public.employee_permission_overrides for all to authenticated
  using (public.has_permission('employees.manage')) with check (public.has_permission('employees.manage'));

create policy "auditors read" on public.audit_logs for select to authenticated
  using (public.has_permission('audit.view'));
revoke insert, update, delete, truncate on public.audit_logs from authenticated;
