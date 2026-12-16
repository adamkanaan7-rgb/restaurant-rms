-- Phase 2b: dining areas (hall, terrace...) and restaurant tables.
-- Never deleted (orders will point at them): deactivate instead. "Busy/free" comes from open orders, not stored here.

create table public.dining_areas (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique check (length(trim(name)) between 1 and 80),
  sort_order integer not null default 0,
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.restaurant_tables (
  id         uuid primary key default gen_random_uuid(),
  area_id    uuid not null references public.dining_areas (id) on delete restrict,
  name       text not null check (length(trim(name)) between 1 and 40),
  seats      smallint not null default 4 check (seats between 1 and 100),
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (area_id, name)
);
create index restaurant_tables_area_idx on public.restaurant_tables (area_id);

create trigger touch_updated_at before update on public.dining_areas
  for each row execute function private.touch_updated_at();
create trigger touch_updated_at before update on public.restaurant_tables
  for each row execute function private.touch_updated_at();
create trigger audit after insert or update or delete on public.dining_areas
  for each row execute function private.audit_row('id');
create trigger audit after insert or update or delete on public.restaurant_tables
  for each row execute function private.audit_row('id');

alter table public.dining_areas      enable row level security;
alter table public.restaurant_tables enable row level security;
revoke all on public.dining_areas, public.restaurant_tables from anon;
revoke delete, truncate on public.dining_areas, public.restaurant_tables from authenticated;

-- Every active employee sees the floor (POS); only tables.manage changes it.
create policy "staff read" on public.dining_areas for select to authenticated using (private.my_rank() is not null);
create policy "table managers insert" on public.dining_areas for insert to authenticated with check (public.has_permission('tables.manage'));
create policy "table managers update" on public.dining_areas for update to authenticated
  using (public.has_permission('tables.manage')) with check (public.has_permission('tables.manage'));

create policy "staff read" on public.restaurant_tables for select to authenticated using (private.my_rank() is not null);
create policy "table managers insert" on public.restaurant_tables for insert to authenticated with check (public.has_permission('tables.manage'));
create policy "table managers update" on public.restaurant_tables for update to authenticated
  using (public.has_permission('tables.manage')) with check (public.has_permission('tables.manage'));
