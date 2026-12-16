-- Phase 5: expenses (add, void, no edits), shifts (own clock in/out, manager closes), money report numbers.

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000000067', 'm-waiter@test'),
  ('00000000-0000-0000-0000-000000000069', 'm-manager@test');
insert into public.employees (id, full_name, role_id) values
  ('00000000-0000-0000-0000-000000000067', 'M Waiter', 'waiter'),
  ('00000000-0000-0000-0000-000000000069', 'M Manager', 'manager');
insert into public.menu_categories (id, name) values ('00000000-0000-0000-0000-000000006c01', 'M Food');
insert into public.products (id, category_id, name, price) values
  ('00000000-0000-0000-0000-000000006d01', '00000000-0000-0000-0000-000000006c01', 'M Lobiani', 8);
insert into public.ingredients (id, name, unit) values ('00000000-0000-0000-0000-000000006e01', 'M Beans', 'kg');
insert into public.recipe_items values ('00000000-0000-0000-0000-000000006d01', '00000000-0000-0000-0000-000000006e01', 0.5);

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
create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Asia/Tbilisi')::date $$;

create function pg_temp.rep() returns jsonb language sql as $$ select public.money_report(pg_temp.today(), pg_temp.today()) $$;

-- Expenses
select pg_temp.act_as('69');
insert into public.expense_categories (id, name) values ('00000000-0000-0000-0000-000000006f01', 'M Rent');
insert into public.expenses (category_id, amount, method, note) values ('00000000-0000-0000-0000-000000006f01', 100, 'bank', 'December');
insert into ids select 'e', id from public.expenses where note = 'December';
insert into public.expenses (category_id, amount, method) values ('00000000-0000-0000-0000-000000006f01', 30, 'cash');
select pg_temp.expect_denied($$update public.expenses set amount = 1$$, 'editing an expense');
select pg_temp.expect_denied($$delete from public.expenses$$, 'deleting an expense');
select pg_temp.expect_denied($$insert into public.expenses (category_id, amount, method, spent_on) values ('00000000-0000-0000-0000-000000006f01', 5, 'cash', pg_temp.today() + 1)$$, 'expense in the future');
select pg_temp.expect_denied($$insert into public.expenses (category_id, amount, method, created_by) values ('00000000-0000-0000-0000-000000006f01', 5, 'cash', '00000000-0000-0000-0000-000000000067')$$, 'expense in someone else''s name');
select public.void_expense(pg_temp.id('e'), 'entered twice');
select pg_temp.expect_denied($$select public.void_expense(pg_temp.id('e'), 'again')$$, 'voiding twice');
select pg_temp.expect_denied($$select public.void_expense(pg_temp.id('e'), '')$$, 'void without reason');
reset role;

select pg_temp.act_as('67');
select pg_temp.check((select count(*) from public.expenses) = 0, 'waiter sees no expenses');
select pg_temp.expect_denied($$insert into public.expenses (category_id, amount, method) values ('00000000-0000-0000-0000-000000006f01', 5, 'cash')$$, 'waiter adds expense');
select pg_temp.expect_denied($$select public.money_report(current_date, current_date)$$, 'waiter opens report');

-- Shifts: waiter clocks in once, can't close others
select public.clock_in();
select pg_temp.expect_denied($$select public.clock_in()$$, 'clock in twice');
select pg_temp.expect_denied($$select public.clock_out('00000000-0000-0000-0000-000000000069')$$, 'waiter clocks out manager');
select pg_temp.expect_denied($$insert into public.employee_shifts (employee_id) values (auth.uid())$$, 'writing shifts directly');
select pg_temp.check((select count(*) from public.employee_shifts) = 1, 'waiter sees own shift only');
reset role;

select pg_temp.act_as('69');
select public.clock_in();
select public.clock_out('00000000-0000-0000-0000-000000000067');
select pg_temp.check((select count(*) from public.employee_shifts where clock_out is null) = 1, 'manager closed the waiter''s shift, own still open');
select pg_temp.expect_denied($$select public.clock_out('00000000-0000-0000-0000-000000000067')$$, 'clock out when not in');

-- Report: sell 2 lobiani (16), beans bought 10 kg at 3.00 -> goods cost 1 kg x 3 = 3
select public.move_stock('00000000-0000-0000-0000-000000006e01', 'purchase', 10, 3);
insert into ids values ('o', public.open_order(null));
select public.add_order_item(pg_temp.id('o'), '00000000-0000-0000-0000-000000006d01', 2);
select public.pay_order(pg_temp.id('o'), 'cash', 6);
select public.pay_order(pg_temp.id('o'), 'card', 10);
select pg_temp.check((select (r->>'cash')::numeric >= 6 and (r->>'card')::numeric >= 10 from (select pg_temp.rep() as r) x), 'report has the cash and card payments');
select pg_temp.check((select (r->>'revenue')::numeric = (r->>'cash')::numeric + (r->>'card')::numeric from (select pg_temp.rep() as r) x), 'revenue = cash + card');
select pg_temp.check((select (r->>'expenses')::numeric >= 30 and not (r->'by_category' @> '[{"name":"M Rent","total":130}]') from (select pg_temp.rep() as r) x), 'voided expense not counted');
select pg_temp.check((select r->'by_category' @> '[{"name":"M Rent","total":30}]' from (select pg_temp.rep() as r) x), 'rent = 30');
select pg_temp.check((select r->'top_items' @> '[{"name":"M Lobiani","qty":2}]' from (select pg_temp.rep() as r) x), 'top item lobiani x2');
select pg_temp.check((select (r->>'goods_cost')::numeric >= 3 from (select pg_temp.rep() as r) x), 'goods cost includes 3.00 of beans');
select pg_temp.check((select r->'hours' @> '[{"name":"M Waiter"}]' from (select pg_temp.rep() as r) x), 'hours listed');
select pg_temp.expect_denied($$select public.money_report(current_date, current_date - 1)$$, 'backwards range');
reset role;
