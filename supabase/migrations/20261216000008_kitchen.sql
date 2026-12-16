-- Phase 3: kitchen display. Products belong to a kitchen station (none = not cooked, e.g. bottled drinks).
-- The waiter "sends" an order: its unsent items get kitchen_status 'new'. Kitchen moves each item
-- new -> preparing -> ready, the waiter marks it served. Forward only; timestamps kept for prep-time reports.

create table public.kitchen_stations (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique check (length(trim(name)) between 1 and 80),
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger touch_updated_at before update on public.kitchen_stations
  for each row execute function private.touch_updated_at();
create trigger audit after insert or update or delete on public.kitchen_stations
  for each row execute function private.audit_row('id');

alter table public.kitchen_stations enable row level security;
revoke all on public.kitchen_stations from anon;
revoke delete, truncate on public.kitchen_stations from authenticated;
create policy "staff read" on public.kitchen_stations for select to authenticated using (private.my_rank() is not null);
create policy "menu managers insert" on public.kitchen_stations for insert to authenticated with check (public.has_permission('menu.manage'));
create policy "menu managers update" on public.kitchen_stations for update to authenticated
  using (public.has_permission('menu.manage')) with check (public.has_permission('menu.manage'));

alter table public.products add column station_id uuid references public.kitchen_stations (id);

-- One station to start with; every existing product goes there (change per product on the Menu page).
with k as (insert into public.kitchen_stations (name) values ('Kitchen') returning id)
update public.products set station_id = (select id from k);

alter table public.order_items
  add column station_id     uuid references public.kitchen_stations (id),  -- copied from product when sent
  add column kitchen_status text check (kitchen_status in ('new', 'preparing', 'ready', 'served')),  -- null = not sent
  add column sent_at        timestamptz,
  add column ready_at       timestamptz,
  add column served_at      timestamptz;
create index order_items_kitchen_idx on public.order_items (kitchen_status) where kitchen_status in ('new', 'preparing', 'ready');

-- Only unsent lines without extras stack; a sent line is the kitchen's and stays as it is.
create or replace function public.add_order_item(p_order uuid, p_product uuid, p_qty integer default 1) returns void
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

  update public.order_items i set quantity = quantity + p_qty
  where order_id = p_order and product_id = p_product and unit_price = pr.price and status = 'active'
    and kitchen_status is null
    and not exists (select 1 from public.order_item_modifiers m where m.order_item_id = i.id and m.status = 'active');
  if not found then
    insert into public.order_items (order_id, product_id, name, unit_price, quantity, created_by)
    values (p_order, p_product, pr.name, pr.price, p_qty, auth.uid());
  end if;
end $$;

-- Extras can't be added once the kitchen has the item.
create or replace function public.add_item_modifier(p_item uuid, p_modifier uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_order uuid; m record;
begin
  perform private.require('orders.create');
  select order_id into v_order from public.order_items where id = p_item and status = 'active';
  if not found then raise exception 'Item not found' using errcode = 'P0002'; end if;
  perform private.lock_order(v_order);
  if (select kitchen_status from public.order_items where id = p_item) is not null then
    raise exception 'Already sent to the kitchen. Add a new item instead.' using errcode = '23514';
  end if;
  select md.name, md.price into m
  from public.modifiers md join public.order_items i on i.id = p_item join public.products p on p.id = i.product_id
  where md.id = p_modifier and md.is_active and md.category_id = p.category_id;
  if not found then raise exception 'Extra not available for this item' using errcode = '23514'; end if;
  insert into public.order_item_modifiers (order_item_id, modifier_id, name, price, created_by)
  values (p_item, p_modifier, m.name, m.price, auth.uid());
exception when unique_violation then
  raise exception 'This extra is already on the item' using errcode = '23505';
end $$;

-- Sends every unsent item that has a station. Returns how many lines were sent.
create function public.send_to_kitchen(p_order uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  perform private.require('orders.create');
  perform private.lock_order(p_order);
  update public.order_items i set kitchen_status = 'new', sent_at = now(), station_id = p.station_id
  from public.products p
  where p.id = i.product_id and p.station_id is not null
    and i.order_id = p_order and i.status = 'active' and i.kitchen_status is null;
  get diagnostics n = row_count;
  return n;
end $$;

-- Moves one item a step forward. Kitchen: new -> preparing -> ready. Waiter (or kitchen): ready -> served.
create function public.set_kitchen_status(p_item uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare prev text := case p_status when 'preparing' then 'new' when 'ready' then 'preparing' when 'served' then 'ready' end;
begin
  if prev is null then raise exception 'Unknown status' using errcode = '23514'; end if;
  if p_status = 'served' then
    if not (public.has_permission('kitchen.view') or public.has_permission('orders.create')) then
      perform private.require('orders.create');
    end if;
  else
    perform private.require('kitchen.view');
  end if;
  update public.order_items set kitchen_status = p_status,
    ready_at = case when p_status = 'ready' then now() else ready_at end,
    served_at = case when p_status = 'served' then now() else served_at end
  where id = p_item and status = 'active' and kitchen_status = prev;
  if not found then
    raise exception 'Item is not waiting for that step (maybe someone else already did it)' using errcode = '23514';
  end if;
end $$;

-- What the kitchen screen shows: sent items not yet served, plus cancelled ones so cooks stop making them.
create function public.kitchen_queue() returns table (
  item_id uuid, order_id uuid, order_no bigint, table_name text, station_id uuid, name text, quantity integer,
  extras text, kitchen_status text, item_status text, sent_at timestamptz, waiting_minutes integer)
language sql stable security definer set search_path = '' as $$
  select i.id, o.id, o.order_no, t.name, i.station_id, i.name, i.quantity,
    (select string_agg(m.name, ', ' order by m.created_at) from public.order_item_modifiers m
      where m.order_item_id = i.id and m.status = 'active'),
    i.kitchen_status, case when i.status = 'void' or o.status = 'void' then 'void' else 'active' end, i.sent_at,
    floor(extract(epoch from now() - i.sent_at) / 60)::integer
  from public.order_items i
  join public.orders o on o.id = i.order_id
  left join public.restaurant_tables t on t.id = o.table_id
  where public.has_permission('kitchen.view')
    and i.kitchen_status in ('new', 'preparing', 'ready')
    and ((i.status = 'active' and o.status <> 'void')
         or greatest(i.voided_at, o.voided_at) > now() - interval '30 minutes')
  order by i.sent_at, o.order_no, i.created_at
$$;

revoke execute on function public.send_to_kitchen(uuid), public.set_kitchen_status(uuid, text), public.kitchen_queue() from public, anon;
grant execute on function public.send_to_kitchen(uuid), public.set_kitchen_status(uuid, text), public.kitchen_queue() to authenticated;
