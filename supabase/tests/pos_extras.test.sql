-- Extras: managed by menu.manage, only for items of their category, frozen price, counted in totals.

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a7', 'extra-manager@test'),
  ('00000000-0000-0000-0000-0000000000a8', 'extra-waiter@test');
insert into public.employees (id, full_name, role_id) values
  ('00000000-0000-0000-0000-0000000000a7', 'Extra Manager', 'manager'),
  ('00000000-0000-0000-0000-0000000000a8', 'Extra Waiter', 'waiter');
insert into public.menu_categories (id, name) values
  ('00000000-0000-0000-0000-00000000ec01', 'Extra Khachapuri'),
  ('00000000-0000-0000-0000-00000000ec02', 'Extra Drinks');
insert into public.products (id, category_id, name, price) values
  ('00000000-0000-0000-0000-00000000ed01', '00000000-0000-0000-0000-00000000ec01', 'Imeruli', 15.00),
  ('00000000-0000-0000-0000-00000000ed02', '00000000-0000-0000-0000-00000000ec02', 'Borjomi', 3.00);

create function pg_temp.act_as(id text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000' || id)::text, false);
  set role authenticated;
end $$;
create function pg_temp.expect_denied(sql text, label text) returns void language plpgsql as $$
begin
  execute sql;
  raise exception 'FAIL (should be denied): %', label;
exception when insufficient_privilege or check_violation or unique_violation or no_data_found then
  raise notice 'ok: % denied (%)', label, sqlerrm;
end $$;
create function pg_temp.check(ok boolean, label text) returns void language plpgsql as $$
begin
  if not coalesce(ok, false) then raise exception 'FAIL: %', label; end if;
  raise notice 'ok: %', label;
end $$;
create temp table ids (k text primary key, id uuid);
grant all on ids to authenticated;
create function pg_temp.id(key text) returns uuid language sql as $$ select id from ids where k = key $$;
create function pg_temp.total() returns numeric language sql as $$ select total from public.order_totals where order_id = pg_temp.id('o') $$;

-- Manager defines extras
select pg_temp.act_as('a7');
insert into public.modifiers (id, category_id, name, price) values
  ('00000000-0000-0000-0000-00000000ee01', '00000000-0000-0000-0000-00000000ec01', 'Extra cheese', 2.00),
  ('00000000-0000-0000-0000-00000000ee02', '00000000-0000-0000-0000-00000000ec01', 'Egg', 1.50);
select pg_temp.expect_denied('delete from public.modifiers', 'delete extra');
reset role;

-- Waiter orders 2 Imeruli with extra cheese, 1 plain, 1 Borjomi
select pg_temp.act_as('a8');
select pg_temp.expect_denied($$insert into public.modifiers (category_id, name, price) values ('00000000-0000-0000-0000-00000000ec01', 'Hack', 0)$$, 'waiter adds extra to menu');
insert into ids values ('o', public.open_order(null));
select public.add_order_item(pg_temp.id('o'), '00000000-0000-0000-0000-00000000ed01', 2);
insert into ids select 'cheesy', id from public.order_items where order_id = pg_temp.id('o');
select public.add_item_modifier(pg_temp.id('cheesy'), '00000000-0000-0000-0000-00000000ee01');
select pg_temp.check(pg_temp.total() = 34.00, '2 x (15 + 2 cheese) = 34');
select pg_temp.expect_denied($$select public.add_item_modifier(pg_temp.id('cheesy'), '00000000-0000-0000-0000-00000000ee01')$$, 'same extra twice');
select public.add_order_item(pg_temp.id('o'), '00000000-0000-0000-0000-00000000ed01');
select pg_temp.check((select count(*) from public.order_items where order_id = pg_temp.id('o')) = 2, 'plain Imeruli does not stack onto line with extras');
select public.add_order_item(pg_temp.id('o'), '00000000-0000-0000-0000-00000000ed02');
insert into ids select 'drink', id from public.order_items where order_id = pg_temp.id('o') and name = 'Borjomi';
select pg_temp.expect_denied($$select public.add_item_modifier(pg_temp.id('drink'), '00000000-0000-0000-0000-00000000ee02')$$, 'egg on a drink (other category)');
select pg_temp.check(pg_temp.total() = 52.00, '34 + 15 + 3 = 52');
select pg_temp.expect_denied($$select public.void_item_modifier((select id from public.order_item_modifiers limit 1), 'x')$$, 'waiter removes extra');
reset role;

-- Price change on the menu does not touch the order
update public.modifiers set price = 9 where id = '00000000-0000-0000-0000-00000000ee01';
select pg_temp.check(pg_temp.total() = 52.00, 'extra price frozen on order');

-- Manager removes the extra with a reason
select pg_temp.act_as('a7');
select public.void_item_modifier((select id from public.order_item_modifiers limit 1), 'guest changed mind');
select pg_temp.check(pg_temp.total() = 48.00, 'removed extra leaves total');
select public.add_item_modifier(pg_temp.id('cheesy'), '00000000-0000-0000-0000-00000000ee01');
select pg_temp.check(pg_temp.total() = 66.00, 're-added at new price 9: 2 x 24 + 15 + 3 = 66');
reset role;
select pg_temp.check((select count(*) from public.order_item_modifiers) = 2, 'removed extra kept as void');
