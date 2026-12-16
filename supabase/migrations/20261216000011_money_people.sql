-- Phase 5: expenses, staff shifts (clock in/out) and the report numbers.
-- Expenses are never edited or deleted: a wrong one is voided with a reason and entered again.

create table public.expense_categories (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique check (length(trim(name)) between 1 and 80),
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger touch_updated_at before update on public.expense_categories
  for each row execute function private.touch_updated_at();
create trigger audit after insert or update or delete on public.expense_categories
  for each row execute function private.audit_row('id');

create table public.expenses (
  id          uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.expense_categories (id),
  spent_on    date not null default (now() at time zone 'Asia/Tbilisi')::date,
  amount      numeric(12,2) not null check (amount > 0),
  method      text not null check (method in ('cash', 'card', 'bank')),
  note        text check (length(note) <= 200),
  status      text not null default 'active' check (status in ('active', 'void')),
  created_by  uuid not null default auth.uid() references public.employees (id),
  created_at  timestamptz not null default now(),
  void_reason text,
  voided_by   uuid references public.employees (id),
  voided_at   timestamptz
);
create index expenses_spent_on_idx on public.expenses (spent_on);
create trigger audit after insert or update or delete on public.expenses
  for each row execute function private.audit_row('id');

alter table public.expense_categories enable row level security;
alter table public.expenses enable row level security;
revoke all on public.expense_categories, public.expenses from anon;
revoke delete, truncate on public.expense_categories from authenticated;
revoke update, delete, truncate on public.expenses from authenticated;  -- void via function

create policy "expense readers" on public.expense_categories for select to authenticated using (public.has_permission('expenses.view') or public.has_permission('expenses.manage'));
create policy "expense managers insert" on public.expense_categories for insert to authenticated with check (public.has_permission('expenses.manage'));
create policy "expense managers update" on public.expense_categories for update to authenticated
  using (public.has_permission('expenses.manage')) with check (public.has_permission('expenses.manage'));
create policy "expense readers" on public.expenses for select to authenticated using (public.has_permission('expenses.view'));
-- New rows only as yourself, active, not in the future.
create policy "expense managers insert" on public.expenses for insert to authenticated with check (
  public.has_permission('expenses.manage') and created_by = auth.uid() and status = 'active'
  and void_reason is null and voided_by is null and voided_at is null
  and spent_on <= (now() at time zone 'Asia/Tbilisi')::date);

create function public.void_expense(p_expense uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require('expenses.manage');
  update public.expenses set status = 'void', void_reason = private.clean_reason(p_reason),
    voided_by = auth.uid(), voided_at = now()
  where id = p_expense and status = 'active';
  if not found then raise exception 'Expense not found' using errcode = 'P0002'; end if;
end $$;

-------------------------------------------------------------------------------
-- Shifts: each employee clocks themselves in and out. A manager can clock out someone who forgot.
-------------------------------------------------------------------------------
create table public.employee_shifts (
  id          uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id),
  clock_in    timestamptz not null default now(),
  clock_out   timestamptz check (clock_out > clock_in),
  closed_by   uuid references public.employees (id)
);
create unique index employee_shifts_one_open on public.employee_shifts (employee_id) where clock_out is null;
create trigger audit after insert or update or delete on public.employee_shifts
  for each row execute function private.audit_row('id');

alter table public.employee_shifts enable row level security;
revoke all on public.employee_shifts from anon;
revoke insert, update, delete, truncate on public.employee_shifts from authenticated;  -- functions only
create policy "own or manager" on public.employee_shifts for select to authenticated
  using (employee_id = auth.uid() or public.has_permission('shifts.manage'));

create function public.clock_in() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if private.my_rank() is null then raise exception 'Not an active employee' using errcode = '42501'; end if;
  insert into public.employee_shifts (employee_id) values (auth.uid());
exception when unique_violation then
  raise exception 'Already clocked in' using errcode = '23505';
end $$;

-- No argument = yourself. Someone else needs shifts.manage.
create function public.clock_out(p_employee uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare who uuid := coalesce(p_employee, auth.uid());
begin
  if private.my_rank() is null then raise exception 'Not an active employee' using errcode = '42501'; end if;
  if who <> auth.uid() then perform private.require('shifts.manage'); end if;
  update public.employee_shifts set clock_out = now(), closed_by = auth.uid()
  where employee_id = who and clock_out is null;
  if not found then raise exception 'Not clocked in' using errcode = 'P0002'; end if;
end $$;

-------------------------------------------------------------------------------
-- Report: one function, money only from recorded payments and expenses, days in Tbilisi time.
-- Goods cost is an estimate: stock sold x average purchase price of that ingredient.
-------------------------------------------------------------------------------
create function public.money_report(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  perform private.require('reports.view');
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception 'Choose a range of at most one year' using errcode = '23514';
  end if;
  with pay as (
    select method, amount from public.payments
    where status = 'completed' and (created_at at time zone 'Asia/Tbilisi')::date between p_from and p_to
  ), exp as (
    select c.name, e.amount from public.expenses e join public.expense_categories c on c.id = e.category_id
    where e.status = 'active' and e.spent_on between p_from and p_to
  ), closed as (
    select id from public.orders
    where status = 'closed' and (closed_at at time zone 'Asia/Tbilisi')::date between p_from and p_to
  ), avg_cost as (
    select ingredient_id, sum(unit_cost * quantity) / sum(quantity) as cost
    from public.stock_movements where kind = 'purchase' and unit_cost is not null group by ingredient_id
  ), cogs as (
    select coalesce(sum(-m.quantity * a.cost), 0) as v
    from public.stock_movements m join avg_cost a using (ingredient_id)
    where m.kind = 'sale' and (m.created_at at time zone 'Asia/Tbilisi')::date between p_from and p_to
  )
  select jsonb_build_object(
    'revenue',  (select coalesce(sum(amount), 0) from pay),
    'cash',     (select coalesce(sum(amount), 0) from pay where method = 'cash'),
    'card',     (select coalesce(sum(amount), 0) from pay where method = 'card'),
    'orders',   (select count(*) from closed),
    'expenses', (select coalesce(sum(amount), 0) from exp),
    'goods_cost', (select round(v, 2) from cogs),
    'by_category', (select coalesce(jsonb_agg(x order by x.total desc), '[]') from
                     (select name, sum(amount) as total from exp group by name) x),
    'top_items', (select coalesce(jsonb_agg(x order by x.revenue desc), '[]') from
                   (select i.name, sum(i.quantity) as qty, sum(i.quantity * i.unit_price) as revenue
                    from public.order_items i join closed o on o.id = i.order_id
                    where i.status = 'active' group by i.name order by 3 desc limit 10) x),
    'hours', (select coalesce(jsonb_agg(x order by x.hours desc), '[]') from
               (select e.full_name as name, round(sum(extract(epoch from (coalesce(s.clock_out, now()) - s.clock_in))) / 3600, 1) as hours
                from public.employee_shifts s join public.employees e on e.id = s.employee_id
                where (s.clock_in at time zone 'Asia/Tbilisi')::date between p_from and p_to
                group by e.full_name) x)
  ) into r;
  return r;
end $$;

revoke execute on function public.void_expense(uuid, text), public.clock_in(), public.clock_out(uuid),
  public.money_report(date, date) from public, anon;
grant execute on function public.void_expense(uuid, text), public.clock_in(), public.clock_out(uuid),
  public.money_report(date, date) to authenticated;
