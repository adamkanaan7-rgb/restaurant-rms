-- Discounts: only orders.discount, percent/amount math, never below paid, one active, audited.

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000f1', 'disc-manager@test'),
  ('00000000-0000-0000-0000-0000000000f2', 'disc-cashier@test');
insert into public.employees (id, full_name, role_id) values
  ('00000000-0000-0000-0000-0000000000f1', 'Disc Manager', 'manager'),
  ('00000000-0000-0000-0000-0000000000f2', 'Disc Cashier', 'cashier');
insert into public.menu_categories (id, name) values ('00000000-0000-0000-0000-00000000fc01', 'Disc Food');
insert into public.products (id, category_id, name, price) values
  ('00000000-0000-0000-0000-00000000fd01', '00000000-0000-0000-0000-00000000fc01', 'Mtsvadi', 33.33);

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
create function pg_temp.o() returns uuid language sql as $$ select id from ids where k = 'o' $$;
create function pg_temp.tot() returns public.order_totals language sql as $$ select * from public.order_totals where order_id = pg_temp.o() $$;

select pg_temp.act_as('f2');
insert into ids values ('o', public.open_order(null));
select public.add_order_item(pg_temp.o(), '00000000-0000-0000-0000-00000000fd01', 3);  -- 99.99
select pg_temp.expect_denied($$select public.set_discount(pg_temp.o(), 'percent', 10, 'friend')$$, 'cashier gives discount');
reset role;

select pg_temp.act_as('f1');
select public.set_discount(pg_temp.o(), 'percent', 10, 'regular guest');
select pg_temp.check((pg_temp.tot()).discount = 10.00 and (pg_temp.tot()).total = 89.99, '10% of 99.99 = 10.00 (rounded), total 89.99');
select public.set_discount(pg_temp.o(), 'amount', 500, 'staff meal');
select pg_temp.check((pg_temp.tot()).discount = 99.99 and (pg_temp.tot()).total = 0, 'fixed discount never more than subtotal');
select pg_temp.check((select count(*) from public.order_discounts where status = 'active') = 1, 'replacing keeps one active discount');
select pg_temp.expect_denied($$select public.set_discount(pg_temp.o(), 'percent', 101, 'x')$$, 'over 100%');
select pg_temp.expect_denied($$select public.set_discount(pg_temp.o(), 'amount', 5, '')$$, 'no reason');
select pg_temp.expect_denied($$select public.pay_order(pg_temp.o(), 'cash', 1)$$, 'pay when total is 0');
select public.set_discount(pg_temp.o(), 'amount', 9.99, 'loyalty');
select pg_temp.check(not public.pay_order(pg_temp.o(), 'cash', 50), 'part payment after discount');
select pg_temp.expect_denied($$select public.set_discount(pg_temp.o(), 'amount', 60, 'x')$$, 'discount below paid amount');
select public.remove_discount(pg_temp.o(), 'mistake');
select pg_temp.check((pg_temp.tot()).total = 99.99, 'removed discount restores total');
select pg_temp.check(public.pay_order(pg_temp.o(), 'card', 49.99), 'pay the rest closes');
select pg_temp.expect_denied($$select public.set_discount(pg_temp.o(), 'percent', 5, 'late')$$, 'discount on closed order');
reset role;

select pg_temp.check((select count(*) from public.order_discounts) = 3 and (select count(*) from public.order_discounts where status = 'void') = 3, 'no discount deleted, all 3 now void');
select pg_temp.check((select count(*) from public.audit_logs where entity = 'order_discounts') = 6, 'discounts audited');
