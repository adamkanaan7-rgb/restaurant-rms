-- Moving orders between tables: needs orders.transfer, only to a free active table, audited.

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000b7', 'move-waiter@test'),
  ('00000000-0000-0000-0000-0000000000b8', 'move-kitchen@test');
insert into public.employees (id, full_name, role_id) values
  ('00000000-0000-0000-0000-0000000000b7', 'Move Waiter', 'waiter'),
  ('00000000-0000-0000-0000-0000000000b8', 'Move Kitchen', 'kitchen');
insert into public.dining_areas (id, name) values ('00000000-0000-0000-0000-00000000ba01', 'Move Hall');
insert into public.restaurant_tables (id, area_id, name, is_active) values
  ('00000000-0000-0000-0000-00000000bb01', '00000000-0000-0000-0000-00000000ba01', 'M1', true),
  ('00000000-0000-0000-0000-00000000bb02', '00000000-0000-0000-0000-00000000ba01', 'M2', true),
  ('00000000-0000-0000-0000-00000000bb03', '00000000-0000-0000-0000-00000000ba01', 'M3', true),
  ('00000000-0000-0000-0000-00000000bb04', '00000000-0000-0000-0000-00000000ba01', 'M4 off', false);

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

select pg_temp.act_as('b7');
insert into ids values ('a', public.open_order('00000000-0000-0000-0000-00000000bb01'));
insert into ids values ('b', public.open_order('00000000-0000-0000-0000-00000000bb02'));
select public.move_order(pg_temp.id('a'), '00000000-0000-0000-0000-00000000bb03');
select pg_temp.check((select table_id from public.orders where id = pg_temp.id('a')) = '00000000-0000-0000-0000-00000000bb03', 'order moved M1 -> M3');
select pg_temp.expect_denied($$select public.move_order(pg_temp.id('a'), '00000000-0000-0000-0000-00000000bb02')$$, 'move onto busy table');
select pg_temp.expect_denied($$select public.move_order(pg_temp.id('a'), '00000000-0000-0000-0000-00000000bb04')$$, 'move onto inactive table');
select public.void_order(pg_temp.id('b'), 'test');
select pg_temp.expect_denied($$select public.move_order(pg_temp.id('b'), '00000000-0000-0000-0000-00000000bb01')$$, 'move a cancelled order');
reset role;

select pg_temp.act_as('b8');
select pg_temp.expect_denied($$select public.move_order(pg_temp.id('a'), '00000000-0000-0000-0000-00000000bb01')$$, 'kitchen moves order');
reset role;

select pg_temp.check(exists (select 1 from public.audit_logs where entity = 'orders' and entity_id = pg_temp.id('a')::text
  and old_data ->> 'table_id' = '00000000-0000-0000-0000-00000000bb01' and new_data ->> 'table_id' = '00000000-0000-0000-0000-00000000bb03'), 'move audited with old and new table');
