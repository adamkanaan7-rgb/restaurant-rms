-- Phase 2a: menu (categories and products with prices).
-- Products are never deleted (old orders will point at them): deactivate instead.
-- Prices include VAT. Orders will copy name and price at the moment of sale.

create table public.menu_categories (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique check (length(trim(name)) between 1 and 80),
  sort_order integer not null default 0,
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.products (
  id          uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.menu_categories (id) on delete restrict,
  name        text not null check (length(trim(name)) between 1 and 120),
  price       numeric(12,2) not null check (price >= 0),
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (category_id, name)
);
create index products_category_idx on public.products (category_id);

create trigger touch_updated_at before update on public.menu_categories
  for each row execute function private.touch_updated_at();
create trigger touch_updated_at before update on public.products
  for each row execute function private.touch_updated_at();
create trigger audit after insert or update or delete on public.menu_categories
  for each row execute function private.audit_row('id');
create trigger audit after insert or update or delete on public.products
  for each row execute function private.audit_row('id');

alter table public.menu_categories enable row level security;
alter table public.products        enable row level security;
revoke all on public.menu_categories, public.products from anon;
revoke delete, truncate on public.menu_categories, public.products from authenticated;

-- Every active employee reads the menu (POS, kitchen); only menu.manage changes it.
create policy "staff read" on public.menu_categories for select to authenticated using (private.my_rank() is not null);
create policy "menu managers insert" on public.menu_categories for insert to authenticated with check (public.has_permission('menu.manage'));
create policy "menu managers update" on public.menu_categories for update to authenticated
  using (public.has_permission('menu.manage')) with check (public.has_permission('menu.manage'));

create policy "staff read" on public.products for select to authenticated using (private.my_rank() is not null);
create policy "menu managers insert" on public.products for insert to authenticated with check (public.has_permission('menu.manage'));
create policy "menu managers update" on public.products for update to authenticated
  using (public.has_permission('menu.manage')) with check (public.has_permission('menu.manage'));
