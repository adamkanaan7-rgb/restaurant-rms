-- POS rules: only DB functions write orders, prices frozen, no overpay, permissions, nothing deleted.

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c1', 'pos-manager@test'),
  ('00000000-0000-0000-0000-0000000000c2', 'pos-waiter1@test'),
  ('00000000-0000-0000-0000-0000000000c3', 'pos-waiter2@test'),
  ('00000000-0000-0000-0000-0000000000c4', 'pos-cashier@test');
insert into public.employees (id, full_name, role_id) values
  ('00000000-0000-0000-0000-0000000000c1', 'POS Manager', 'manager'),
  ('00000000-0000-0000-0000-0000000000c2', 'POS Waiter 1', 'waiter'),
  ('00000000-0000-0000-0000-0000000000c3', 'POS Waiter 2', 'waiter'),
  ('00000000-0000-0000-0000-0000000000c4', 'POS Cashier', 'cashier');
insert into public.dining_areas (id, name) values ('00000000-0000-0000-0000-00000000aa01', 'POS Hall');
insert into public.restaurant_tables (id, area_id, name) values
  ('00000000-0000-0000-0000-00000000ab01', '00000000-0000-0000-0000-00000000aa01', '1');
insert into public.menu_categories (id, name) values ('00000000-0000-0000-0000-00000000ac01', 'POS Food');
insert into public.products (id, category_id, name, price) values
  ('00000000-0000-0000-0000-00000000ad01', '00000000-0000-0000-0000-00000000ac01', 'Khinkali', 10.00),
  ('00000000-0000-0000-0000-00000000ad02', '00000000-0000-0000-0000-00000000ac01', 'Lemonade', 2.50);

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
create function pg_temp.paid(o uuid) returns numeric language sql as $$ select paid from public.order_totals where order_id = o $$;

-- Waiter 1 opens table 1 and orders
select pg_temp.act_as('c2');
insert into ids values ('o1', public.open_order('00000000-0000-0000-0000-00000000ab01'));
select public.add_order_item(pg_temp.id('o1'), '00000000-0000-0000-0000-00000000ad01', 2);
select public.add_order_item(pg_temp.id('o1'), '00000000-0000-0000-0000-00000000ad02');
select public.add_order_item(pg_temp.id('o1'), '00000000-0000-0000-0000-00000000ad01');
select pg_temp.check((select count(*) from public.order_items where order_id = pg_temp.id('o1')) = 2, 'same product goes on one line');
select pg_temp.check(pg_temp.total(pg_temp.id('o1')) = 32.50, 'total 3 x 10 + 2.50 = 32.50');
select pg_temp.check('00000000-0000-0000-0000-00000000ab01' = any (array(select public.busy_tables())), 'table shows busy');
select pg_temp.expect_denied($$select public.void_order_item((select id from public.order_items limit 1), 'x')$$, 'waiter voids item');
select pg_temp.expect_denied($$select public.pay_order(pg_temp.id('o1'), 'cash', 1)$$, 'waiter takes payment');
select pg_temp.expect_denied($$select public.void_order(pg_temp.id('o1'), 'oops')$$, 'waiter voids order with items');
select pg_temp.expect_denied($$insert into public.payments (order_id, method, amount, created_by) values (pg_temp.id('o1'), 'cash', 32.5, auth.uid())$$, 'waiter writes payment directly');
select pg_temp.expect_denied($$update public.orders set status = 'closed'$$, 'waiter closes order directly');
select pg_temp.expect_denied($$update public.order_items set unit_price = 0$$, 'waiter changes price directly');
select pg_temp.expect_denied($$delete from public.order_items$$, 'waiter deletes items');
-- an empty order opened by mistake can be voided by the waiter
insert into ids values ('o2', public.open_order(null));
select public.void_order(pg_temp.id('o2'), 'opened by mistake');
reset role;

-- Menu price change does not touch the order
update public.products set price = 99 where id = '00000000-0000-0000-0000-00000000ad01';
select pg_temp.check(pg_temp.total(pg_temp.id('o1')) = 32.50, 'price frozen on order item');

-- Waiter 2 cannot see or touch waiter 1's order, nor open the same table
select pg_temp.act_as('c3');
select pg_temp.check((select count(*) from public.orders) = 0, 'waiter 2 sees no orders of waiter 1');
select pg_temp.check((select count(*) from public.order_items) = 0, 'waiter 2 sees no items of waiter 1');
select pg_temp.expect_denied($$select public.add_order_item(pg_temp.id('o1'), '00000000-0000-0000-0000-00000000ad02')$$, 'waiter 2 adds to other order');
select pg_temp.expect_denied($$select public.open_order('00000000-0000-0000-0000-00000000ab01')$$, 'second open order on same table');
reset role;

-- Cashier takes split payment
select pg_temp.act_as('c4');
select pg_temp.check((select count(*) from public.orders) = 2, 'cashier sees all orders');
select pg_temp.check(not public.pay_order(pg_temp.id('o1'), 'cash', 20), 'part payment keeps order open');
select pg_temp.expect_denied($$select public.pay_order(pg_temp.id('o1'), 'card', 15)$$, 'overpay');
select pg_temp.expect_denied($$select public.pay_order(pg_temp.id('o1'), 'card', 1.001)$$, '3 decimals');
select pg_temp.expect_denied($$select public.pay_order(pg_temp.id('o1'), 'bitcoin', 1)$$, 'unknown method');
select pg_temp.check(public.pay_order(pg_temp.id('o1'), 'card', 12.50), 'full payment closes order');
select pg_temp.check((select status from public.orders where id = pg_temp.id('o1')) = 'closed', 'order closed');
select pg_temp.expect_denied($$select public.add_order_item(pg_temp.id('o1'), '00000000-0000-0000-0000-00000000ad02')$$, 'add to closed order');
select pg_temp.expect_denied($$select public.void_payment((select id from public.payments where method = 'card'), 'wrong')$$, 'cashier voids payment');
reset role;

-- Manager fixes mistakes
select pg_temp.act_as('c1');
select public.void_payment((select id from public.payments where method = 'card'), 'was cash');
select pg_temp.check((select status from public.orders where id = pg_temp.id('o1')) = 'open', 'voided payment reopens order');
select pg_temp.check(pg_temp.paid(pg_temp.id('o1')) = 20, 'paid counts only completed payments');
select pg_temp.expect_denied($$select public.void_payment((select id from public.payments where method = 'card'), 'again')$$, 'void same payment twice');
select pg_temp.expect_denied($$select public.void_order_item((select id from public.order_items where name = 'Lemonade'), '')$$, 'void without reason');
select public.void_order_item((select id from public.order_items where name = 'Lemonade'), 'customer changed mind');
select pg_temp.check(pg_temp.total(pg_temp.id('o1')) = 30, 'voided item leaves total');
select pg_temp.expect_denied($$select public.void_order_item((select id from public.order_items where name = 'Khinkali'), 'x')$$, 'void below paid amount');
select pg_temp.expect_denied($$select public.void_order(pg_temp.id('o1'), 'x')$$, 'void order that has payments');
select pg_temp.check(public.pay_order(pg_temp.id('o1'), 'cash', 10), 'pay rest closes order');
reset role;

-- Everything still there, and audited
select pg_temp.check((select count(*) from public.order_items) = 2 and (select count(*) from public.payments) = 3, 'nothing deleted');
select pg_temp.check((select count(*) from public.audit_logs where entity = 'payments') >= 4, 'payments audited');
select pg_temp.check(exists (select 1 from public.orders where status = 'void' and void_reason = 'opened by mistake'), 'void reason kept');
set role anon;
select pg_temp.expect_denied('select * from public.orders', 'anon reads orders');
select pg_temp.expect_denied($$select public.open_order(null)$$, 'anon opens order');
reset role;
