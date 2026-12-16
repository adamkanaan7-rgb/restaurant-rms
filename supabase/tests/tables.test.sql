-- Table rules: staff read, only tables.manage writes, nothing deleted, changes audited.

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000d1', 'tables-manager@test'),
  ('00000000-0000-0000-0000-0000000000d2', 'tables-waiter@test'),
  ('00000000-0000-0000-0000-0000000000d3', 'tables-gone@test')
on conflict do nothing;
insert into public.employees (id, full_name, role_id, is_active) values
  ('00000000-0000-0000-0000-0000000000d1', 'Tables Manager', 'manager', true),
  ('00000000-0000-0000-0000-0000000000d2', 'Tables Waiter',  'waiter',  true),
  ('00000000-0000-0000-0000-0000000000d3', 'Tables Gone',    'waiter',  false);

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

-- Manager sets up the floor
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d1');
insert into public.dining_areas (id, name) values ('00000000-0000-0000-0000-0000000000a1', 'Hall');
insert into public.restaurant_tables (id, area_id, name, seats)
  values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', 'T1', 4);
update public.restaurant_tables set seats = 6 where id = '00000000-0000-0000-0000-0000000000b1';
select pg_temp.expect_denied($$insert into public.restaurant_tables (area_id, name, seats)
  values ('00000000-0000-0000-0000-0000000000a1', 'Bad', 0)$$, 'zero seats');
select pg_temp.expect_denied($$insert into public.restaurant_tables (area_id, name, seats)
  values ('00000000-0000-0000-0000-0000000000a1', 'T1', 2)$$, 'duplicate table name in area');
select pg_temp.expect_denied('delete from public.restaurant_tables', 'manager deletes table');
select pg_temp.expect_denied('delete from public.dining_areas', 'manager deletes area');
select pg_temp.check((select seats from public.restaurant_tables where id = '00000000-0000-0000-0000-0000000000b1') = 6, 'seats stored');
reset role;

-- Waiter reads, cannot change
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d2');
select pg_temp.check((select count(*) from public.restaurant_tables where id = '00000000-0000-0000-0000-0000000000b1') = 1, 'waiter reads tables');
select pg_temp.expect_denied($$insert into public.dining_areas (name) values ('Hack')$$, 'waiter adds area');
update public.restaurant_tables set seats = 1;
reset role;
select pg_temp.check((select seats from public.restaurant_tables where id = '00000000-0000-0000-0000-0000000000b1') = 6, 'waiter cannot change seats');

-- Deactivated employee and anonymous visitor see nothing
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d3');
select pg_temp.check((select count(*) from public.restaurant_tables) = 0, 'deactivated employee reads no tables');
reset role;
set role anon;
select pg_temp.expect_denied('select * from public.restaurant_tables', 'anon reads tables');
reset role;

-- Seat change is in the audit log with before/after
select pg_temp.check(exists (
  select 1 from public.audit_logs where entity = 'restaurant_tables' and action = 'update'
    and actor_id = '00000000-0000-0000-0000-0000000000d1'
    and old_data ->> 'seats' = '4' and new_data ->> 'seats' = '6'), 'seat change audited');

-- Floor plan positions: manager places tables, waiter can't, off-plan values refused
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d1');
update public.restaurant_tables set pos_x = 25.5, pos_y = 60, shape = 'round' where id = '00000000-0000-0000-0000-0000000000b1';
select pg_temp.expect_denied($$update public.restaurant_tables set pos_x = 120 where id = '00000000-0000-0000-0000-0000000000b1'$$, 'position off the plan');
select pg_temp.expect_denied($$update public.restaurant_tables set shape = 'star' where id = '00000000-0000-0000-0000-0000000000b1'$$, 'unknown shape');
reset role;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d2');
update public.restaurant_tables set pos_x = 1;
reset role;
select pg_temp.check((select pos_x = 25.5 and pos_y = 60 and shape = 'round' from public.restaurant_tables where id = '00000000-0000-0000-0000-0000000000b1'), 'manager placed table; waiter could not move it');
