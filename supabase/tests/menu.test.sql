-- Menu rules: staff read, only menu.manage writes, nothing deleted, price changes audited.

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'menu-manager@test'),
  ('00000000-0000-0000-0000-0000000000e2', 'menu-waiter@test'),
  ('00000000-0000-0000-0000-0000000000e3', 'menu-gone@test')
on conflict do nothing;
insert into public.employees (id, full_name, role_id, is_active) values
  ('00000000-0000-0000-0000-0000000000e1', 'Menu Manager', 'manager', true),
  ('00000000-0000-0000-0000-0000000000e2', 'Menu Waiter',  'waiter',  true),
  ('00000000-0000-0000-0000-0000000000e3', 'Menu Gone',    'waiter',  false);

create function pg_temp.act_as(id text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', id)::text, false);
  set role authenticated;
end $$;
create function pg_temp.expect_denied(sql text, label text) returns void language plpgsql as $$
begin
  execute sql;
  raise exception 'FAIL (should be denied): %', label;
exception when insufficient_privilege or check_violation or unique_violation then
  raise notice 'ok: % denied', label;
end $$;
create function pg_temp.check(ok boolean, label text) returns void language plpgsql as $$
begin
  if not coalesce(ok, false) then raise exception 'FAIL: %', label; end if;
  raise notice 'ok: %', label;
end $$;

-- Manager builds the menu
select pg_temp.act_as('00000000-0000-0000-0000-0000000000e1');
insert into public.menu_categories (id, name) values ('00000000-0000-0000-0000-0000000000c1', 'Khachapuri');
insert into public.products (id, category_id, name, price)
  values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000c1', 'Adjaruli', 18.50);
update public.products set price = 19.90 where id = '00000000-0000-0000-0000-0000000000f1';
select pg_temp.expect_denied($$insert into public.products (category_id, name, price)
  values ('00000000-0000-0000-0000-0000000000c1', 'Bad', -1)$$, 'negative price');
select pg_temp.expect_denied($$insert into public.products (category_id, name, price)
  values ('00000000-0000-0000-0000-0000000000c1', 'Adjaruli', 5)$$, 'duplicate product name in category');
select pg_temp.expect_denied('delete from public.products', 'manager deletes product');
select pg_temp.expect_denied('delete from public.menu_categories', 'manager deletes category');
select pg_temp.check((select price from public.products where id = '00000000-0000-0000-0000-0000000000f1') = 19.90, 'price stored exactly');
reset role;

-- Waiter reads, cannot change
select pg_temp.act_as('00000000-0000-0000-0000-0000000000e2');
select pg_temp.check((select count(*) from public.products) = 1, 'waiter reads menu');
select pg_temp.expect_denied($$insert into public.menu_categories (name) values ('Hack')$$, 'waiter adds category');
update public.products set price = 0;
reset role;
select pg_temp.check((select price from public.products where id = '00000000-0000-0000-0000-0000000000f1') = 19.90, 'waiter cannot change price');

-- Deactivated employee and anonymous visitor see nothing
select pg_temp.act_as('00000000-0000-0000-0000-0000000000e3');
select pg_temp.check((select count(*) from public.products) = 0, 'deactivated employee reads no menu');
reset role;
set role anon;
select pg_temp.expect_denied('select * from public.products', 'anon reads menu');
reset role;

-- Price change is in the audit log with before/after
select pg_temp.check(exists (
  select 1 from public.audit_logs where entity = 'products' and action = 'update'
    and actor_id = '00000000-0000-0000-0000-0000000000e1'
    and old_data ->> 'price' = '18.50' and new_data ->> 'price' = '19.90'), 'price change audited');

-- Sections inside sections, no loops
reset role;
select set_config('request.jwt.claims', '', false);
insert into public.menu_categories (id, name) values ('00000000-0000-0000-0000-0000000009a1', 'Grp A'), ('00000000-0000-0000-0000-0000000009a2', 'Grp B');
update public.menu_categories set parent_id = '00000000-0000-0000-0000-0000000009a1' where id = '00000000-0000-0000-0000-0000000009a2';
do $$ begin
  update public.menu_categories set parent_id = '00000000-0000-0000-0000-0000000009a2' where id = '00000000-0000-0000-0000-0000000009a1';
  raise exception 'FAIL: loop allowed';
exception when check_violation then raise notice 'ok: section loop refused';
end $$;
