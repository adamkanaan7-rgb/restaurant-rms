-- Phase 4: stock. Ingredients, a recipe per menu product, and stock movements.
-- Current stock = sum of movements (one source of truth). Movements are never changed or deleted:
-- a mistake is fixed with a new movement (usually a stock count).

create table public.ingredients (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique check (length(trim(name)) between 1 and 80),
  unit       text not null check (unit in ('kg', 'g', 'l', 'ml', 'pcs')),
  low_stock  numeric(12,3) not null default 0 check (low_stock >= 0),  -- warn at or below this
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger touch_updated_at before update on public.ingredients
  for each row execute function private.touch_updated_at();
create trigger audit after insert or update or delete on public.ingredients
  for each row execute function private.audit_row('id');

-- How much of each ingredient one portion of a product uses.
create table public.recipe_items (
  product_id    uuid not null references public.products (id),
  ingredient_id uuid not null references public.ingredients (id),
  quantity      numeric(12,3) not null check (quantity > 0),
  primary key (product_id, ingredient_id)
);
create trigger audit after insert or update or delete on public.recipe_items
  for each row execute function private.audit_row('product_id');

create table public.stock_movements (
  id            uuid primary key default gen_random_uuid(),
  ingredient_id uuid not null references public.ingredients (id),
  kind          text not null check (kind in ('purchase', 'waste', 'count', 'sale')),
  quantity      numeric(12,3) not null check (quantity <> 0),  -- + in, - out
  unit_cost     numeric(12,2) check (unit_cost >= 0),          -- purchases only, for cost reports later
  note          text check (length(note) <= 200),
  order_id      uuid references public.orders (id),            -- sales only
  created_by    uuid references auth.users (id),
  created_at    timestamptz not null default now()
);
create index stock_movements_ingredient_idx on public.stock_movements (ingredient_id, created_at desc);
create index stock_movements_order_idx on public.stock_movements (order_id) where order_id is not null;

alter table public.ingredients enable row level security;
alter table public.recipe_items enable row level security;
alter table public.stock_movements enable row level security;
revoke all on public.ingredients, public.recipe_items, public.stock_movements from anon;
revoke delete, truncate on public.ingredients from authenticated;
revoke insert, update, delete, truncate on public.stock_movements from authenticated;  -- functions only

create policy "stock readers" on public.ingredients for select to authenticated using (public.has_permission('inventory.view'));
create policy "stock managers insert" on public.ingredients for insert to authenticated with check (public.has_permission('inventory.manage'));
create policy "stock managers update" on public.ingredients for update to authenticated
  using (public.has_permission('inventory.manage')) with check (public.has_permission('inventory.manage'));

create policy "stock readers" on public.recipe_items for select to authenticated using (public.has_permission('inventory.view'));
create policy "stock managers insert" on public.recipe_items for insert to authenticated with check (public.has_permission('inventory.manage'));
create policy "stock managers update" on public.recipe_items for update to authenticated
  using (public.has_permission('inventory.manage')) with check (public.has_permission('inventory.manage'));
create policy "stock managers delete" on public.recipe_items for delete to authenticated using (public.has_permission('inventory.manage'));

create policy "stock readers" on public.stock_movements for select to authenticated using (public.has_permission('inventory.view'));

create view public.stock_levels with (security_invoker = true) as
  select i.id, i.name, i.unit, i.low_stock, i.is_active, coalesce(sum(m.quantity), 0)::numeric(12,3) as stock
  from public.ingredients i left join public.stock_movements m on m.ingredient_id = i.id
  group by i.id;
grant select on public.stock_levels to authenticated;

-- Purchase (+), waste (-) or count (sets stock to what was counted). Locks the ingredient so two
-- counts at once can't both compute from the same old stock.
create function public.move_stock(p_ingredient uuid, p_kind text, p_qty numeric, p_cost numeric default null, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare cur numeric; delta numeric;
begin
  perform private.require('inventory.manage');
  perform 1 from public.ingredients where id = p_ingredient for update;
  if not found then raise exception 'Ingredient not found' using errcode = 'P0002'; end if;
  if p_qty is null or p_qty < 0 or p_qty <> round(p_qty, 3) or p_qty > 999999 then
    raise exception 'Quantity must be 0 or more, at most 3 decimals' using errcode = '23514';
  end if;
  if p_cost is not null and (p_kind <> 'purchase' or p_cost < 0) then
    raise exception 'Cost only for purchases, 0 or more' using errcode = '23514';
  end if;
  select coalesce(sum(quantity), 0) into cur from public.stock_movements where ingredient_id = p_ingredient;
  delta := case p_kind when 'purchase' then p_qty when 'waste' then -p_qty when 'count' then p_qty - cur end;
  if delta is null then raise exception 'Unknown kind' using errcode = '23514'; end if;
  if delta = 0 then
    if p_kind = 'count' then return; end if;  -- count matches: nothing to record
    raise exception 'Quantity must be more than 0' using errcode = '23514';
  end if;
  insert into public.stock_movements (ingredient_id, kind, quantity, unit_cost, note, created_by)
  values (p_ingredient, p_kind, delta, p_cost, nullif(trim(p_note), ''), auth.uid());
end $$;

-- Makes an order's sale movements match what it used: recipe x quantity of active items when
-- closed, nothing when open or void. Writes only the difference, so paying twice never deducts
-- twice, and a refunded + changed + re-paid order ends up right.
-- shortcut: extras (modifiers) use no stock; add modifier recipes if needed.
create function private.sync_order_stock() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.stock_movements (ingredient_id, kind, quantity, order_id, created_by)
  select ingredient_id, 'sale', -(need - done), new.id, auth.uid()
  from (
    select coalesce(n.ingredient_id, d.ingredient_id) as ingredient_id, coalesce(n.qty, 0) as need, coalesce(d.qty, 0) as done
    from (select r.ingredient_id, sum(r.quantity * i.quantity) as qty
          from public.order_items i join public.recipe_items r on r.product_id = i.product_id
          where i.order_id = new.id and i.status = 'active' and new.status = 'closed'
          group by r.ingredient_id) n
    full join (select ingredient_id, -sum(quantity) as qty from public.stock_movements
               where order_id = new.id and kind = 'sale' group by ingredient_id) d
      on d.ingredient_id = n.ingredient_id
  ) x
  where need <> done;
  return null;
end $$;

create trigger sync_stock after update of status on public.orders
  for each row when (old.status is distinct from new.status) execute function private.sync_order_stock();

revoke execute on function public.move_stock(uuid, text, numeric, numeric, text) from public, anon;
grant execute on function public.move_stock(uuid, text, numeric, numeric, text) to authenticated;
