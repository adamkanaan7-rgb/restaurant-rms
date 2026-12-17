-- Russian UI + menu names in English and Russian.
-- Empty translation = show the Georgian `name`. Order items keep their frozen Georgian name.
alter table public.roles add column name_ru text;
update public.roles set name_ru = case id
  when 'owner' then 'Владелец' when 'admin' then 'Администратор' when 'manager' then 'Менеджер' when 'cashier' then 'Кассир'
  when 'waiter' then 'Официант' when 'kitchen' then 'Повар' else name_en end;

alter table public.employees drop constraint if exists employees_preferred_locale_check;
alter table public.employees add constraint employees_preferred_locale_check check (preferred_locale in ('ka','en','ru'));

alter table public.menu_categories add column name_en text, add column name_ru text;
alter table public.products        add column name_en text, add column name_ru text;
alter table public.modifiers       add column name_en text, add column name_ru text;
