-- Phase 2d: order discounts (percent or fixed GEL), one active per order, with reason.
-- Replacing or removing a discount voids the old row; nothing is deleted.

create table public.order_discounts (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid not null references public.orders (id),
  kind        text not null check (kind in ('percent', 'amount')),
  value       numeric(12,2) not null check (value > 0 and (kind <> 'percent' or value <= 100)),
  reason      text not null,
  status      text not null default 'active' check (status in ('active', 'void')),
  created_by  uuid not null references public.employees (id),
  created_at  timestamptz not null default now(),
  void_reason text,
  voided_by   uuid references public.employees (id),
  voided_at   timestamptz
);
create unique index order_discounts_one_active on public.order_discounts (order_id) where status = 'active';

create trigger audit after insert or update or delete on public.order_discounts
  for each row execute function private.audit_row('order_id');

alter table public.order_discounts enable row level security;
revoke all on public.order_discounts from anon;
revoke insert, update, delete, truncate on public.order_discounts from authenticated;
create policy "of visible orders" on public.order_discounts for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id));

-- Totals: subtotal (items) - discount = total. Everything that checks money uses order_total.
create function private.order_subtotal(p_order uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(unit_price * quantity), 0) from public.order_items where order_id = p_order and status = 'active'
$$;

create function private.order_discount(p_order uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case d.kind when 'percent' then round(s.sub * d.value / 100, 2) else least(d.value, s.sub) end
    from public.order_discounts d, (select private.order_subtotal(p_order) as sub) s
    where d.order_id = p_order and d.status = 'active'), 0)
$$;

create or replace function private.order_total(p_order uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select private.order_subtotal(p_order) - private.order_discount(p_order)
$$;

create or replace view public.order_totals with (security_invoker = true) as
select o.id as order_id,
  private.order_total(o.id)::numeric(12,2) as total,
  private.order_paid(o.id)::numeric(12,2) as paid,
  private.order_subtotal(o.id)::numeric(12,2) as subtotal,
  private.order_discount(o.id)::numeric(12,2) as discount
from public.orders o;

-- Sets (or replaces) the order's discount.
create function public.set_discount(p_order uuid, p_kind text, p_value numeric, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require('orders.discount');
  perform private.lock_order(p_order);
  update public.order_discounts set status = 'void', void_reason = 'replaced', voided_by = auth.uid(), voided_at = now()
  where order_id = p_order and status = 'active';
  insert into public.order_discounts (order_id, kind, value, reason, created_by)
  values (p_order, p_kind, p_value, private.clean_reason(p_reason), auth.uid());
  if private.order_paid(p_order) > private.order_total(p_order) then
    raise exception 'More is already paid than the new total. Void a payment first.' using errcode = '23514';
  end if;
end $$;

create function public.remove_discount(p_order uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require('orders.discount');
  perform private.lock_order(p_order);
  update public.order_discounts set status = 'void', void_reason = private.clean_reason(p_reason),
    voided_by = auth.uid(), voided_at = now()
  where order_id = p_order and status = 'active';
  if not found then raise exception 'No discount on this order' using errcode = 'P0002'; end if;
end $$;

revoke execute on function public.set_discount(uuid, text, numeric, text), public.remove_discount(uuid, text) from public, anon;
grant execute on function public.set_discount(uuid, text, numeric, text), public.remove_discount(uuid, text) to authenticated;
