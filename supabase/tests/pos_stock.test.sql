-- Stock: who may see/change it, purchase/waste/count math, sale deducted once per paid order,
-- refund + change + re-pay ends right, void returns stock.

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000000057', 's-waiter@test'),
  ('00000000-0000-0000-0000-000000000059', 's-manager@test');
insert into public.employees (id, full_name, role_id) values
  ('00000000-0000-0000-0000-000000000057', 'S Waiter', 'waiter'),
  ('00000000-0000-0000-0000-000000000059', 'S Manager', 'manager');
insert into public.menu_categories (id, name) values ('00000000-0000-0000-0000-000000005c01', 'S Food');
insert into public.products (id, category_id, name, price) values
  ('00000000-0000-0000-0000-000000005d01', '00000000-0000-0000-0000-000000005c01', 'S Khachapuri', 10),
  ('00000000-0000-0000-0000-000000005d02', '00000000-0000-0000-0000-000000005c01', 'S Bread', 1);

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
create function pg_temp.stock(n text) returns numeric language sql as $$ select stock from public.stock_levels where name = n $$;

-- Manager sets up ingredients, recipe, stock
select pg_temp.act_as('59');
insert into public.ingredients (id, name, unit, low_stock) values
  ('00000000-0000-0000-0000-000000005e01', 'S Cheese', 'kg', 1),
  ('00000000-0000-0000-0000-000000005e02', 'S Flour', 'kg', 0);
insert into public.recipe_items values
  ('00000000-0000-0000-0000-000000005d01', '00000000-0000-0000-0000-000000005e01', 0.25),
  ('00000000-0000-0000-0000-000000005d01', '00000000-0000-0000-0000-000000005e02', 0.2);
select public.move_stock('00000000-0000-0000-0000-000000005e01', 'purchase', 10, 18.50, 'market');
select public.move_stock('00000000-0000-0000-0000-000000005e01', 'waste', 0.5, null, 'spoiled');
select pg_temp.check(pg_temp.stock('S Cheese') = 9.5, 'buy 10, waste 0.5 = 9.5');
select public.move_stock('00000000-0000-0000-0000-000000005e02', 'count', 5);
select pg_temp.check(pg_temp.stock('S Flour') = 5, 'count sets flour to 5');
select public.move_stock('00000000-0000-0000-0000-000000005e02', 'count', 5);
select pg_temp.check((select count(*) from public.stock_movements where ingredient_id = '00000000-0000-0000-0000-000000005e02') = 1, 'same count adds no row');
select pg_temp.expect_denied($$select public.move_stock('00000000-0000-0000-0000-000000005e01', 'waste', -1)$$, 'negative quantity');
select pg_temp.expect_denied($$select public.move_stock('00000000-0000-0000-0000-000000005e01', 'waste', 1, 3)$$, 'cost on waste');
select pg_temp.expect_denied($$select public.move_stock('00000000-0000-0000-0000-000000005e01', 'gift', 1)$$, 'unknown kind');
select pg_temp.expect_denied($$insert into public.stock_movements (ingredient_id, kind, quantity) values ('00000000-0000-0000-0000-000000005e01', 'purchase', 100)$$, 'writing movements directly');
select pg_temp.expect_denied($$delete from public.stock_movements$$, 'deleting movements');
reset role;

-- Waiter: no stock access
select pg_temp.act_as('57');
select pg_temp.check((select count(*) from public.stock_levels) = 0, 'waiter sees no stock');
select pg_temp.expect_denied($$select public.move_stock('00000000-0000-0000-0000-000000005e01', 'purchase', 1)$$, 'waiter buying stock');
select pg_temp.expect_denied($$insert into public.ingredients (name, unit) values ('S Hack', 'kg')$$, 'waiter adding ingredient');
reset role;

-- Sale: 2 khachapuri + 1 bread (no recipe). Deducted only when fully paid.
select pg_temp.act_as('59');
insert into ids values ('o', public.open_order(null));
select public.add_order_item(pg_temp.id('o'), '00000000-0000-0000-0000-000000005d01', 2);
select public.add_order_item(pg_temp.id('o'), '00000000-0000-0000-0000-000000005d02');
select public.pay_order(pg_temp.id('o'), 'cash', 1);
select pg_temp.check(pg_temp.stock('S Cheese') = 9.5, 'part paid: nothing deducted');
select public.pay_order(pg_temp.id('o'), 'card', 20);
select pg_temp.check(pg_temp.stock('S Cheese') = 9.0 and pg_temp.stock('S Flour') = 4.6, 'paid: cheese -0.5, flour -0.4');

-- Refund card, cancel one khachapuri, pay again: net use = 1 khachapuri.
insert into ids select 'card', id from public.payments where order_id = pg_temp.id('o') and method = 'card';
select public.void_payment(pg_temp.id('card'), 'wrong amount');
select pg_temp.check(pg_temp.stock('S Cheese') = 9.5, 'reopened: stock back');
insert into ids select 'kh', id from public.order_items where order_id = pg_temp.id('o') and name = 'S Khachapuri' and quantity = 2;
select public.void_order_item(pg_temp.id('kh'), 'guest changed mind');
select public.add_order_item(pg_temp.id('o'), '00000000-0000-0000-0000-000000005d01');
select public.pay_order(pg_temp.id('o'), 'card', 10);
select pg_temp.check(pg_temp.stock('S Cheese') = 9.25 and pg_temp.stock('S Flour') = 4.8, 'final: 1 khachapuri used');
select pg_temp.check((select -sum(quantity) from public.stock_movements where order_id = pg_temp.id('o') and ingredient_id = '00000000-0000-0000-0000-000000005e01') = 0.25, 'order net cheese 0.25');

-- Refund everything and void the order: all stock back.
update ids set id = (select id from public.payments where order_id = pg_temp.id('o') and status = 'completed' and method = 'card') where k = 'card';
select public.void_payment(pg_temp.id('card'), 'refund');
select public.void_payment((select id from public.payments where order_id = pg_temp.id('o') and status = 'completed'), 'refund');
select public.void_order(pg_temp.id('o'), 'guest left');
select pg_temp.check(pg_temp.stock('S Cheese') = 9.5 and pg_temp.stock('S Flour') = 5, 'void order: stock fully back');
reset role;
