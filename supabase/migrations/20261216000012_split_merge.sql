-- Separate bills and joined tables.
-- Split: move items to a separate bill (an order with no table, linked to the original), paid and printed on its own.
-- Merge: move all items of one table's bill onto another's; the emptied bill is voided with the reason.

alter table public.orders add column split_from uuid references public.orders (id);
create index orders_split_from_idx on public.orders (split_from) where split_from is not null;

-- Moves p_qty of one item line to the open separate bill of this order (made on first use). Returns that bill.
create function public.split_item(p_item uuid, p_qty integer default 1) returns uuid
language plpgsql security definer set search_path = '' as $$
declare it public.order_items; v_bill uuid; v_new uuid;
begin
  perform private.require('orders.transfer');
  select * into it from public.order_items where id = p_item and status = 'active';
  if not found then raise exception 'Item not found' using errcode = 'P0002'; end if;
  perform private.lock_order(it.order_id);
  if (select split_from from public.orders where id = it.order_id) is not null then
    raise exception 'This is already a separate bill' using errcode = '23514';
  end if;
  if p_qty is null or p_qty < 1 or p_qty > it.quantity then
    raise exception 'Quantity must be 1 to %', it.quantity using errcode = '23514';
  end if;

  select id into v_bill from public.orders where split_from = it.order_id and status = 'open' order by created_at limit 1;
  if v_bill is null then
    insert into public.orders (table_id, created_by, split_from) values (null, auth.uid(), it.order_id) returning id into v_bill;
  end if;

  if p_qty = it.quantity then
    update public.order_items set order_id = v_bill where id = it.id;  -- extras move with the line
  else
    update public.order_items set quantity = quantity - p_qty where id = it.id;
    insert into public.order_items (order_id, product_id, name, unit_price, quantity, created_by, station_id, kitchen_status, sent_at, ready_at, served_at)
    values (v_bill, it.product_id, it.name, it.unit_price, p_qty, it.created_by, it.station_id, it.kitchen_status, it.sent_at, it.ready_at, it.served_at)
    returning id into v_new;
    insert into public.order_item_modifiers (order_item_id, modifier_id, name, price, created_by)
    select v_new, modifier_id, name, price, created_by from public.order_item_modifiers where order_item_id = it.id and status = 'active';
  end if;

  if private.order_paid(it.order_id) > private.order_total(it.order_id) then
    raise exception 'More is already paid than would be left. Void a payment first.' using errcode = '23514';
  end if;
  return v_bill;
end $$;

-- Joins p_from's bill into p_into (guests pushed two tables together). Both open, p_from unpaid and undiscounted.
create function public.merge_orders(p_from uuid, p_into uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare n bigint;
begin
  perform private.require('orders.transfer');
  if p_from = p_into then raise exception 'Choose another table' using errcode = '23514'; end if;
  -- lock in id order so two people merging the same pair can't deadlock
  perform private.lock_order(least(p_from, p_into));
  perform private.lock_order(greatest(p_from, p_into));
  if private.order_paid(p_from) > 0 or exists (select 1 from public.order_discounts where order_id = p_from and status = 'active') then
    raise exception 'That bill has payments or a discount. Remove them first.' using errcode = '23514';
  end if;
  update public.order_items set order_id = p_into where order_id = p_from;
  select order_no into n from public.orders where id = p_into;
  update public.orders set status = 'void', void_reason = 'Merged into #' || n, voided_by = auth.uid(), voided_at = now()
  where id = p_from;
end $$;

revoke execute on function public.split_item(uuid, integer), public.merge_orders(uuid, uuid) from public, anon;
grant execute on function public.split_item(uuid, integer), public.merge_orders(uuid, uuid) to authenticated;
