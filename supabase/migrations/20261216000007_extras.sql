-- Phase 2f: extras (modifiers) like "extra cheese". An extra belongs to a menu category and can be
-- added to any item of that category. Name and price are copied onto the order when added.

create table public.modifiers (
  id          uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.menu_categories (id) on delete restrict,
  name        text not null check (length(trim(name)) between 1 and 80),
  price       numeric(12,2) not null check (price >= 0),
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (category_id, name)
);

create trigger touch_updated_at before update on public.modifiers
  for each row execute function private.touch_updated_at();
create trigger audit after insert or update or delete on public.modifiers
  for each row execute function private.audit_row('id');

alter table public.modifiers enable row level security;
revoke all on public.modifiers from anon;
revoke delete, truncate on public.modifiers from authenticated;
create policy "staff read" on public.modifiers for select to authenticated using (private.my_rank() is not null);
create policy "menu managers insert" on public.modifiers for insert to authenticated with check (public.has_permission('menu.manage'));
create policy "menu managers update" on public.modifiers for update to authenticated
  using (public.has_permission('menu.manage')) with check (public.has_permission('menu.manage'));

create table public.order_item_modifiers (
  id            uuid primary key default gen_random_uuid(),
  order_item_id uuid not null references public.order_items (id),
  modifier_id   uuid not null references public.modifiers (id),
  name          text not null,                              -- frozen at sale
  price         numeric(12,2) not null check (price >= 0),  -- frozen at sale, per unit of the item
  status        text not null default 'active' check (status in ('active', 'void')),
  created_by    uuid not null references public.employees (id),
  created_at    timestamptz not null default now(),
  void_reason   text,
  voided_by     uuid references public.employees (id),
  voided_at     timestamptz
);
create unique index order_item_modifiers_once on public.order_item_modifiers (order_item_id, modifier_id) where status = 'active';

create trigger audit after insert or update or delete on public.order_item_modifiers
  for each row execute function private.audit_row('order_item_id');

alter table public.order_item_modifiers enable row level security;
revoke all on public.order_item_modifiers from anon;
revoke insert, update, delete, truncate on public.order_item_modifiers from authenticated;
create policy "of visible items" on public.order_item_modifiers for select to authenticated
  using (exists (select 1 from public.order_items i where i.id = order_item_id));

-- Item line = (item price + its extras) x quantity.
create or replace function private.order_subtotal(p_order uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum((i.unit_price + coalesce((
    select sum(m.price) from public.order_item_modifiers m where m.order_item_id = i.id and m.status = 'active'), 0)) * i.quantity), 0)
  from public.order_items i where i.order_id = p_order and i.status = 'active'
$$;

-- Same as before, but only stacks onto a line that has no extras.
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
    and not exists (select 1 from public.order_item_modifiers m where m.order_item_id = i.id and m.status = 'active');
  if not found then
    insert into public.order_items (order_id, product_id, name, unit_price, quantity, created_by)
    values (p_order, p_product, pr.name, pr.price, p_qty, auth.uid());
  end if;
end $$;

create function public.add_item_modifier(p_item uuid, p_modifier uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_order uuid; m record;
begin
  perform private.require('orders.create');
  select order_id into v_order from public.order_items where id = p_item and status = 'active';
  if not found then raise exception 'Item not found' using errcode = 'P0002'; end if;
  perform private.lock_order(v_order);
  select md.name, md.price into m
  from public.modifiers md join public.order_items i on i.id = p_item join public.products p on p.id = i.product_id
  where md.id = p_modifier and md.is_active and md.category_id = p.category_id;
  if not found then raise exception 'Extra not available for this item' using errcode = '23514'; end if;
  insert into public.order_item_modifiers (order_item_id, modifier_id, name, price, created_by)
  values (p_item, p_modifier, m.name, m.price, auth.uid());
exception when unique_violation then
  raise exception 'This extra is already on the item' using errcode = '23505';
end $$;

create function public.void_item_modifier(p_item_modifier uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_order uuid;
begin
  perform private.require('orders.void');
  select i.order_id into v_order from public.order_item_modifiers m join public.order_items i on i.id = m.order_item_id
  where m.id = p_item_modifier and m.status = 'active';
  if not found then raise exception 'Extra not found' using errcode = 'P0002'; end if;
  perform private.lock_order(v_order);
  update public.order_item_modifiers set status = 'void', void_reason = private.clean_reason(p_reason),
    voided_by = auth.uid(), voided_at = now()
  where id = p_item_modifier;
  if private.order_paid(v_order) > private.order_total(v_order) then
    raise exception 'More is already paid than the new total. Void a payment first.' using errcode = '23514';
  end if;
end $$;

revoke execute on function public.add_item_modifier(uuid, uuid), public.void_item_modifier(uuid, text) from public, anon;
grant execute on function public.add_item_modifier(uuid, uuid), public.void_item_modifier(uuid, text) to authenticated;
