-- Phase 2c: POS orders, order items and payments.
-- The browser never writes these tables directly: every change goes through one of the functions
-- below, which checks the permission, locks the order row (so two tablets can't pay the same bill
-- twice) and computes totals itself. Nothing is deleted: items, orders and payments get status 'void'
-- with who, when and why. Name and price are copied onto the order item when it is added.

create table public.orders (
  id          uuid primary key default gen_random_uuid(),
  order_no    bigint generated always as identity unique,  -- short number staff can say out loud
  table_id    uuid references public.restaurant_tables (id),  -- null = takeaway
  status      text not null default 'open' check (status in ('open', 'closed', 'void')),
  created_by  uuid not null references public.employees (id),
  created_at  timestamptz not null default now(),
  closed_at   timestamptz,
  void_reason text,
  voided_by   uuid references public.employees (id),
  voided_at   timestamptz
);
create unique index orders_one_open_per_table on public.orders (table_id) where status = 'open';
create index orders_status_idx on public.orders (status, created_at desc);

create table public.order_items (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid not null references public.orders (id),
  product_id  uuid not null references public.products (id),
  name        text not null,                                   -- frozen at sale
  unit_price  numeric(12,2) not null check (unit_price >= 0),  -- frozen at sale
  quantity    integer not null check (quantity between 1 and 999),
  status      text not null default 'active' check (status in ('active', 'void')),
  created_by  uuid not null references public.employees (id),
  created_at  timestamptz not null default now(),
  void_reason text,
  voided_by   uuid references public.employees (id),
  voided_at   timestamptz
);
create index order_items_order_idx on public.order_items (order_id);

create table public.payments (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid not null references public.orders (id),
  method      text not null check (method in ('cash', 'card')),
  amount      numeric(12,2) not null check (amount > 0),
  status      text not null default 'completed' check (status in ('completed', 'void')),
  created_by  uuid not null references public.employees (id),
  created_at  timestamptz not null default now(),
  void_reason text,
  voided_by   uuid references public.employees (id),
  voided_at   timestamptz
);
create index payments_order_idx on public.payments (order_id);

create trigger audit after insert or update or delete on public.orders
  for each row execute function private.audit_row('id');
create trigger audit after insert or update or delete on public.order_items
  for each row execute function private.audit_row('order_id');
create trigger audit after insert or update or delete on public.payments
  for each row execute function private.audit_row('order_id');

-------------------------------------------------------------------------------
-- Reading: you see your own orders; orders.view_all (cashier, manager...) sees all.
-------------------------------------------------------------------------------
alter table public.orders      enable row level security;
alter table public.order_items enable row level security;
alter table public.payments    enable row level security;
revoke all on public.orders, public.order_items, public.payments from anon;
revoke insert, update, delete, truncate on public.orders, public.order_items, public.payments from authenticated;

create policy "own or all with permission" on public.orders for select to authenticated
  using (private.my_rank() is not null and (created_by = auth.uid() or public.has_permission('orders.view_all')));
create policy "of visible orders" on public.order_items for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id));
create policy "of visible orders" on public.payments for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id));

-- Totals for display, computed from items and payments (never stored, never sent by the browser).
create view public.order_totals with (security_invoker = true) as
select o.id as order_id,
  coalesce((select sum(i.unit_price * i.quantity) from public.order_items i where i.order_id = o.id and i.status = 'active'), 0)::numeric(12,2) as total,
  coalesce((select sum(p.amount) from public.payments p where p.order_id = o.id and p.status = 'completed'), 0)::numeric(12,2) as paid
from public.orders o;
revoke all on public.order_totals from anon;

-------------------------------------------------------------------------------
-- Helpers
-------------------------------------------------------------------------------
create function private.require(p text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_permission(p) then
    raise exception 'You do not have permission: %', p using errcode = '42501';
  end if;
end $$;

-- Locks the order for the rest of the transaction and checks the caller may touch it.
create function private.lock_order(p_order uuid, p_must_be_open boolean default true) returns public.orders
language plpgsql security definer set search_path = '' as $$
declare o public.orders;
begin
  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'Order not found' using errcode = 'P0002'; end if;
  if o.created_by <> auth.uid() and not public.has_permission('orders.view_all') then
    raise exception 'This is not your order' using errcode = '42501';
  end if;
  if p_must_be_open and o.status <> 'open' then
    raise exception 'Order is not open' using errcode = '23514';
  end if;
  return o;
end $$;

create function private.order_total(p_order uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(unit_price * quantity), 0) from public.order_items where order_id = p_order and status = 'active'
$$;

create function private.order_paid(p_order uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(amount), 0) from public.payments where order_id = p_order and status = 'completed'
$$;

create function private.clean_reason(p_reason text) returns text
language plpgsql immutable set search_path = '' as $$
begin
  if length(trim(coalesce(p_reason, ''))) not between 1 and 200 then
    raise exception 'A reason is required (max 200 characters)' using errcode = '23514';
  end if;
  return trim(p_reason);
end $$;

-------------------------------------------------------------------------------
-- Actions (called from the app with supabase.rpc)
-------------------------------------------------------------------------------
-- Opens an order on a table (null = takeaway). One open order per table.
create function public.open_order(p_table_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  perform private.require('orders.create');
  if p_table_id is not null and not exists (
       select 1 from public.restaurant_tables t join public.dining_areas a on a.id = t.area_id
       where t.id = p_table_id and t.is_active and a.is_active) then
    raise exception 'Table not available' using errcode = '23514';
  end if;
  insert into public.orders (table_id, created_by) values (p_table_id, auth.uid()) returning id into v;
  return v;
exception when unique_violation then
  raise exception 'This table already has an open order' using errcode = '23505';
end $$;

-- Adds a product; the same product at the same price goes onto the existing line.
create function public.add_order_item(p_order uuid, p_product uuid, p_qty integer default 1) returns void
language plpgsql security definer set search_path = '' as $$
declare pr record;
begin
  perform private.require('orders.create');
  perform private.lock_order(p_order);
  if p_qty is null or p_qty not between 1 and 999 then
    raise exception 'Quantity must be 1 to 999' using errcode = '23514';
  end if;
  select p.name, p.price into pr from public.products p join public.menu_categories c on c.id = p.category_id
  where p.id = p_product and p.is_active and c.is_active;
  if not found then raise exception 'Product not available' using errcode = '23514'; end if;

  update public.order_items set quantity = quantity + p_qty
  where order_id = p_order and product_id = p_product and unit_price = pr.price and status = 'active';
  if not found then
    insert into public.order_items (order_id, product_id, name, unit_price, quantity, created_by)
    values (p_order, p_product, pr.name, pr.price, p_qty, auth.uid());
  end if;
end $$;

create function public.void_order_item(p_item uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_order uuid;
begin
  perform private.require('orders.void');
  select order_id into v_order from public.order_items where id = p_item and status = 'active';
  if not found then raise exception 'Item not found' using errcode = 'P0002'; end if;
  perform private.lock_order(v_order);
  update public.order_items set status = 'void', void_reason = private.clean_reason(p_reason),
    voided_by = auth.uid(), voided_at = now()
  where id = p_item;
  if private.order_paid(v_order) > private.order_total(v_order) then
    raise exception 'More is already paid than the new total. Void a payment first.' using errcode = '23514';
  end if;
end $$;

-- Records a payment. When the bill is fully paid the order closes. Returns true if it closed.
create function public.pay_order(p_order uuid, p_method text, p_amount numeric) returns boolean
language plpgsql security definer set search_path = '' as $$
declare due numeric;
begin
  perform private.require('payments.take');
  perform private.lock_order(p_order);
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'Amount must be more than 0, at most 2 decimals' using errcode = '23514';
  end if;
  due := private.order_total(p_order) - private.order_paid(p_order);
  if due <= 0 then raise exception 'Nothing to pay' using errcode = '23514'; end if;
  if p_amount > due then raise exception 'Amount is more than due (%)', due using errcode = '23514'; end if;

  insert into public.payments (order_id, method, amount, created_by) values (p_order, p_method, p_amount, auth.uid());
  if p_amount = due then
    update public.orders set status = 'closed', closed_at = now() where id = p_order;
    return true;
  end if;
  return false;
end $$;

-- Cancels a whole order. Needs orders.void, except an empty order (opened by mistake).
create function public.void_order(p_order uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require('orders.create');
  perform private.lock_order(p_order);
  if private.order_paid(p_order) > 0 then
    raise exception 'This order has payments. Void them first.' using errcode = '23514';
  end if;
  if private.order_total(p_order) > 0 or exists (select 1 from public.order_items where order_id = p_order and status = 'active') then
    perform private.require('orders.void');
  end if;
  update public.orders set status = 'void', void_reason = private.clean_reason(p_reason),
    voided_by = auth.uid(), voided_at = now()
  where id = p_order;
end $$;

-- Reverses a payment (wrong method, mistake, refund). A closed order opens again.
create function public.void_payment(p_payment uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_order uuid;
begin
  perform private.require('payments.refund');
  select order_id into v_order from public.payments where id = p_payment and status = 'completed';
  if not found then raise exception 'Payment not found' using errcode = 'P0002'; end if;
  if (private.lock_order(v_order, false)).status = 'void' then
    raise exception 'Order is void' using errcode = '23514';
  end if;
  update public.payments set status = 'void', void_reason = private.clean_reason(p_reason),
    voided_by = auth.uid(), voided_at = now()
  where id = p_payment;
  update public.orders set status = 'open', closed_at = null where id = v_order and status = 'closed';
end $$;

-- Which tables are busy, for the floor screen (waiters can't see other waiters' orders).
create function public.busy_tables() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select table_id from public.orders where status = 'open' and table_id is not null and public.has_permission('orders.create')
$$;

revoke execute on function public.open_order(uuid), public.add_order_item(uuid, uuid, integer),
  public.void_order_item(uuid, text), public.pay_order(uuid, text, numeric), public.void_order(uuid, text),
  public.void_payment(uuid, text), public.busy_tables() from public, anon;
grant execute on function public.open_order(uuid), public.add_order_item(uuid, uuid, integer),
  public.void_order_item(uuid, text), public.pay_order(uuid, text, numeric), public.void_order(uuid, text),
  public.void_payment(uuid, text), public.busy_tables() to authenticated;
