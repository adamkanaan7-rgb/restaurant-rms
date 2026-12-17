-- Menu sections can sit inside other sections (Alcohol > Wine > Kakheti wines ...).
alter table public.menu_categories add column parent_id uuid references public.menu_categories(id);
alter table public.menu_categories add constraint menu_categories_not_own_parent check (parent_id <> id);

-- No loops (A inside B inside A): such sections would never show on the order screen.
create function private.check_category_loop() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.parent_id is not null and exists (
    with recursive up(id) as (
      select new.parent_id
      union
      select c.parent_id from public.menu_categories c join up on c.id = up.id where c.parent_id is not null)
    select 1 from up where id = new.id) then
    raise exception 'A section cannot be inside itself' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger check_category_loop before insert or update of parent_id on public.menu_categories
  for each row execute function private.check_category_loop();
