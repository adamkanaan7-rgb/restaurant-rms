-- Kitchen: send once, forward-only status, who may move what, cancelled items shown, sent lines don't change.

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000d7', 'k-waiter@test'),
  ('00000000-0000-0000-0000-0000000000d8', 'k-cook@test'),
  ('00000000-0000-0000-0000-0000000000d9', 'k-manager@test');
insert into public.employees (id, full_name, role_id) values
  ('00000000-0000-0000-0000-0000000000d7', 'K Waiter', 'waiter'),
  ('00000000-0000-0000-0000-0000000000d8', 'K Cook', 'kitchen'),
  ('00000000-0000-0000-0000-0000000000d9', 'K Manager', 'manager');
insert into public.kitchen_stations (id, name) values ('00000000-0000-0000-0000-00000000da01', 'K Grill');
insert into public.menu_categories (id, name) values ('00000000-0000-0000-0000-00000000dc01', 'K Food');
insert into public.products (id, category_id, name, price, station_id) values
  ('00000000-0000-0000-0000-00000000dd01', '00000000-0000-0000-0000-00000000dc01', 'K Mtsvadi', 20, '00000000-0000-0000-0000-00000000da01'),
  ('00000000-0000-0000-0000-00000000dd02', '00000000-0000-0000-0000-00000000dc01', 'K Water', 2, null);
insert into public.modifiers (id, category_id, name, price) values
  ('00000000-0000-0000-0000-00000000de01', '00000000-0000-0000-0000-00000000dc01', 'K Onion', 0.50);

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
create function pg_temp.ks(item uuid) returns text language sql as $$ select kitchen_status from public.order_items where id = item $$;

-- Waiter orders and sends
select pg_temp.act_as('d7');
insert into ids values ('o', public.open_order(null));
select public.add_order_item(pg_temp.id('o'), '00000000-0000-0000-0000-00000000dd01', 2);
select public.add_order_item(pg_temp.id('o'), '00000000-0000-0000-0000-00000000dd02');
insert into ids select 'meat', id from public.order_items where order_id = pg_temp.id('o') and name = 'K Mtsvadi';
select pg_temp.check(public.send_to_kitchen(pg_temp.id('o')) = 1, 'only the item with a station is sent');
select pg_temp.check(public.send_to_kitchen(pg_temp.id('o')) = 0, 'sending again sends nothing new');
select public.add_order_item(pg_temp.id('o'), '00000000-0000-0000-0000-00000000dd01');
select pg_temp.check((select quantity from public.order_items where id = pg_temp.id('meat')) = 2, 'new tap does not change the sent line');
select pg_temp.check(public.send_to_kitchen(pg_temp.id('o')) = 1, 'second round sent as a new line');
select pg_temp.expect_denied($$select public.add_item_modifier(pg_temp.id('meat'), '00000000-0000-0000-0000-00000000de01')$$, 'extra on a sent item');
select pg_temp.expect_denied($$select public.set_kitchen_status(pg_temp.id('meat'), 'preparing')$$, 'waiter starts cooking');
select pg_temp.check((select count(*) from public.kitchen_queue()) = 0, 'waiter sees no kitchen queue');
reset role;

-- Cook works the queue
select pg_temp.act_as('d8');
select pg_temp.check((select count(*) from public.kitchen_queue()) = 2, 'cook sees 2 sent lines');
select pg_temp.check((select count(*) from public.orders) = 0, 'cook cannot read orders directly (no prices, no payments)');
select pg_temp.expect_denied($$select public.set_kitchen_status(pg_temp.id('meat'), 'ready')$$, 'skip a step');
select public.set_kitchen_status(pg_temp.id('meat'), 'preparing');
select pg_temp.expect_denied($$select public.set_kitchen_status(pg_temp.id('meat'), 'preparing')$$, 'same step twice (two screens)');
select public.set_kitchen_status(pg_temp.id('meat'), 'ready');
select pg_temp.expect_denied($$select public.set_kitchen_status(pg_temp.id('meat'), 'new')$$, 'move backwards');
select pg_temp.expect_denied($$select public.open_order(null)$$, 'cook opens an order');
reset role;
select pg_temp.check((select ready_at from public.order_items where id = pg_temp.id('meat')) is not null, 'ready time recorded');

-- Waiter serves
select pg_temp.act_as('d7');
select public.set_kitchen_status(pg_temp.id('meat'), 'served');
select pg_temp.check(pg_temp.ks(pg_temp.id('meat')) = 'served', 'served by waiter');
reset role;

-- Manager cancels the second round: kitchen sees it as cancelled
select pg_temp.act_as('d9');
select public.void_order_item((select id from public.order_items where order_id = pg_temp.id('o') and name = 'K Mtsvadi' and id <> pg_temp.id('meat')), 'guest left');
reset role;
select pg_temp.act_as('d8');
select pg_temp.check((select count(*) from public.kitchen_queue()) = 1 and (select item_status from public.kitchen_queue()) = 'void', 'cancelled item shown as cancelled, served one gone');
select pg_temp.expect_denied($$select public.set_kitchen_status((select item_id from public.kitchen_queue()), 'preparing')$$, 'cook a cancelled item');
reset role;
