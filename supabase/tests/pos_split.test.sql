-- Separate bills (split items) and joining two tables' bills.

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000000077', 'p-waiter@test'),
  ('00000000-0000-0000-0000-000000000078', 'p-waiter2@test'),
  ('00000000-0000-0000-0000-000000000079', 'p-manager@test');
insert into public.employees (id, full_name, role_id) values
  ('00000000-0000-0000-0000-000000000077', 'P Waiter', 'waiter'),
  ('00000000-0000-0000-0000-000000000078', 'P Waiter Two', 'waiter'),
  ('00000000-0000-0000-0000-000000000079', 'P Manager', 'manager');
insert into public.dining_areas (id, name) values ('00000000-0000-0000-0000-000000007a01', 'P Hall');
insert into public.restaurant_tables (id, area_id, name) values
  ('00000000-0000-0000-0000-000000007b01', '00000000-0000-0000-0000-000000007a01', 'P1'),
  ('00000000-0000-0000-0000-000000007b02', '00000000-0000-0000-0000-000000007a01', 'P2'),
  ('00000000-0000-0000-0000-000000007b03', '00000000-0000-0000-0000-000000007a01', 'P3');
insert into public.menu_categories (id, name) values ('00000000-0000-0000-0000-000000007c01', 'P Food');
insert into public.products (id, category_id, name, price) values
  ('00000000-0000-0000-0000-000000007d01', '00000000-0000-0000-0000-000000007c01', 'P Wine', 10),
  ('00000000-0000-0000-0000-000000007d02', '00000000-0000-0000-0000-000000007c01', 'P Salad', 6);
insert into public.modifiers (id, category_id, name, price) values
  ('00000000-0000-0000-0000-000000007e01', '00000000-0000-0000-0000-000000007c01', 'P Ice', 1);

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
create function pg_temp.total(o uuid) returns numeric language sql as $$ select total from public.order_totals where order_id = o $$;

-- Split: 3 wine (one with ice on a separate line) + salad on P1
select pg_temp.act_as('77');
insert into ids values ('o', public.open_order('00000000-0000-0000-0000-000000007b01'));
select public.add_order_item(pg_temp.id('o'), '00000000-0000-0000-0000-000000007d01', 3);
select public.add_order_item(pg_temp.id('o'), '00000000-0000-0000-0000-000000007d02');
insert into ids select 'wine', id from public.order_items where order_id = pg_temp.id('o') and name = 'P Wine';
insert into ids select 'salad', id from public.order_items where order_id = pg_temp.id('o') and name = 'P Salad';
select public.add_item_modifier(pg_temp.id('wine'), '00000000-0000-0000-0000-000000007e01');
select pg_temp.check(pg_temp.total(pg_temp.id('o')) = 39, '3 x (10+1) + 6 = 39');
insert into ids values ('b', public.split_item(pg_temp.id('wine'), 1));
select pg_temp.check(pg_temp.total(pg_temp.id('b')) = 11, 'separate bill: 1 wine with ice = 11');
select pg_temp.check(pg_temp.total(pg_temp.id('o')) = 28, 'original: 2 wine with ice + salad = 28');
select pg_temp.check(public.split_item(pg_temp.id('salad')) = pg_temp.id('b'), 'second split goes to the same separate bill');
select pg_temp.check(pg_temp.total(pg_temp.id('b')) = 17 and pg_temp.total(pg_temp.id('o')) = 22, 'salad moved: 17 / 22');
select pg_temp.check((select split_from from public.orders where id = pg_temp.id('b')) = pg_temp.id('o'), 'bill linked to original');
select pg_temp.expect_denied($$select public.split_item(pg_temp.id('wine'), 3)$$, 'split more than the line has');
select pg_temp.expect_denied($$select public.split_item(pg_temp.id('salad'))$$, 'split from a separate bill');
reset role;

-- Paid too much to split
select pg_temp.act_as('79');
select public.pay_order(pg_temp.id('o'), 'cash', 20);
select pg_temp.expect_denied($$select public.split_item(pg_temp.id('wine'), 1)$$, 'split leaves less than paid');
select pg_temp.check(pg_temp.total(pg_temp.id('o')) = 22, 'refused split changed nothing');
reset role;

-- Merge: P2 bill into P3 bill
select pg_temp.act_as('77');
insert into ids values ('p2', public.open_order('00000000-0000-0000-0000-000000007b02'));
insert into ids values ('p3', public.open_order('00000000-0000-0000-0000-000000007b03'));
select public.add_order_item(pg_temp.id('p2'), '00000000-0000-0000-0000-000000007d02', 2);
select public.add_order_item(pg_temp.id('p3'), '00000000-0000-0000-0000-000000007d01');
select public.merge_orders(pg_temp.id('p2'), pg_temp.id('p3'));
select pg_temp.check(pg_temp.total(pg_temp.id('p3')) = 22, 'P3 has both: 10 + 12');
select pg_temp.check((select status = 'void' and void_reason like 'Merged into #%' from public.orders where id = pg_temp.id('p2')), 'P2 bill voided as merged');
select pg_temp.check(not exists (select 1 from public.busy_tables() b where b = '00000000-0000-0000-0000-000000007b02'), 'P2 table free');
select pg_temp.expect_denied($$select public.merge_orders(pg_temp.id('p3'), pg_temp.id('p3'))$$, 'merge into itself');
select pg_temp.expect_denied($$select public.merge_orders(pg_temp.id('o'), pg_temp.id('p3'))$$, 'merge a bill that has payments');
reset role;

-- Another waiter can't merge someone else's bill
select pg_temp.act_as('78');
insert into ids values ('w2', public.open_order('00000000-0000-0000-0000-000000007b02'));
select pg_temp.expect_denied($$select public.merge_orders(pg_temp.id('w2'), pg_temp.id('p3'))$$, 'merge into another waiter''s bill');
reset role;
