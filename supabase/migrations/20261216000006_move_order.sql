-- Phase 2e: move an open order to another free table (guests change seats). The audit log keeps the old table.

create function public.move_order(p_order uuid, p_table_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require('orders.transfer');
  perform private.lock_order(p_order);
  if not exists (
       select 1 from public.restaurant_tables t join public.dining_areas a on a.id = t.area_id
       where t.id = p_table_id and t.is_active and a.is_active) then
    raise exception 'Table not available' using errcode = '23514';
  end if;
  update public.orders set table_id = p_table_id where id = p_order;
exception when unique_violation then
  raise exception 'That table already has an open order' using errcode = '23505';
end $$;

revoke execute on function public.move_order(uuid, uuid) from public, anon;
grant execute on function public.move_order(uuid, uuid) to authenticated;
