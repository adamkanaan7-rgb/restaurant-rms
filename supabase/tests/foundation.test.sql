-- Security tests for roles, employees, permissions and the audit log.
-- Each check raises an exception (and fails the run) if the rule is broken.

-- Test people
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'owner@test'),
  ('00000000-0000-0000-0000-00000000000b', 'admin@test'),
  ('00000000-0000-0000-0000-00000000000c', 'manager@test'),
  ('00000000-0000-0000-0000-00000000000d', 'waiter@test'),
  ('00000000-0000-0000-0000-00000000000e', 'new@test');
insert into public.employees (id, full_name, role_id) values  -- as server (no user): trusted
  ('00000000-0000-0000-0000-00000000000a', 'Owner',   'owner'),
  ('00000000-0000-0000-0000-00000000000b', 'Admin',   'admin'),
  ('00000000-0000-0000-0000-00000000000c', 'Manager', 'manager'),
  ('00000000-0000-0000-0000-00000000000d', 'Waiter',  'waiter');

create function pg_temp.act_as(who text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-0000-0000-00000000000' || who)::text, false);
  set role authenticated;
end $$;

create function pg_temp.expect_denied(sql text, label text) returns void language plpgsql as $$
begin
  execute sql;
  raise exception 'FAIL (should be denied): %', label;
exception when insufficient_privilege or check_violation then
  raise notice 'ok: % denied', label;
end $$;

create function pg_temp.check(ok boolean, label text) returns void language plpgsql as $$
begin
  if not coalesce(ok, false) then raise exception 'FAIL: %', label; end if;
  raise notice 'ok: %', label;
end $$;

-- Anonymous visitors see nothing
set role anon;
select pg_temp.expect_denied('select * from public.employees', 'anon reads employees');
select pg_temp.expect_denied('select * from public.audit_logs', 'anon reads audit log');
reset role;

-- Waiter
select pg_temp.act_as('d');
select pg_temp.check((select count(*) from public.employees) = 1, 'waiter sees only self');
select pg_temp.check(public.has_permission('orders.create'), 'waiter can create orders');
select pg_temp.check(not public.has_permission('orders.discount'), 'waiter cannot discount');
select pg_temp.check((select count(*) from public.audit_logs) = 0, 'waiter cannot read audit log');
update public.employees set role_id = 'owner' where id = '00000000-0000-0000-0000-00000000000d';
reset role;
select pg_temp.check((select role_id from public.employees where id = '00000000-0000-0000-0000-00000000000d') = 'waiter',
  'waiter cannot promote self');

-- Manager: can view staff, cannot manage them
select pg_temp.act_as('c');
select pg_temp.check((select count(*) from public.employees) = 4, 'manager sees all staff');
select pg_temp.expect_denied(
  $$insert into public.employees (id, full_name, role_id) values ('00000000-0000-0000-0000-00000000000e','New','waiter')$$,
  'manager creates employee');
reset role;

-- Admin: manages staff below admin only
select pg_temp.act_as('b');
insert into public.employees (id, full_name, role_id) values ('00000000-0000-0000-0000-00000000000e', 'New', 'cashier');
select pg_temp.expect_denied($$update public.employees set role_id = 'admin' where id = '00000000-0000-0000-0000-00000000000e'$$,
  'admin promotes someone to admin');
select pg_temp.expect_denied($$update public.employees set role_id = 'owner' where id = '00000000-0000-0000-0000-00000000000b'$$,
  'admin promotes self');
select pg_temp.expect_denied($$update public.employees set is_active = false where id = '00000000-0000-0000-0000-00000000000a'$$,
  'admin deactivates owner');
select pg_temp.expect_denied($$update public.employees set full_name = 'x' where id = '00000000-0000-0000-0000-00000000000b'$$,
  'admin edits self via management rights');
-- individual permission: give the waiter discounts
insert into public.employee_permission_overrides values ('00000000-0000-0000-0000-00000000000d', 'orders.discount', true);
select pg_temp.expect_denied($$insert into public.employee_permission_overrides values ('00000000-0000-0000-0000-00000000000b', 'settings.manage', false)$$,
  'admin changes own permissions');
select pg_temp.expect_denied('delete from public.employees', 'delete employees');
reset role;
select pg_temp.check((select count(*) from public.employees) = 5, 'no employee was deleted');

select pg_temp.act_as('d');
select pg_temp.check(public.has_permission('orders.discount'), 'override grants waiter discounts');
reset role;

-- Owner: can manage anyone else
select pg_temp.act_as('a');
update public.employees set role_id = 'manager' where id = '00000000-0000-0000-0000-00000000000b';
update public.employees set is_active = false where id = '00000000-0000-0000-0000-00000000000e';
select pg_temp.expect_denied($$update public.employees set role_id = 'waiter' where id = '00000000-0000-0000-0000-00000000000a'$$,
  'owner demotes self (would lock restaurant out)');
reset role;

-- Deactivated people lose every permission
select pg_temp.act_as('e');
select pg_temp.check(not public.has_permission('orders.create'), 'deactivated employee has no permissions');
reset role;

-- Audit trail
select pg_temp.check(
  exists (select 1 from public.audit_logs where entity = 'employees' and action = 'update'
          and actor_id = '00000000-0000-0000-0000-00000000000a'
          and entity_id = '00000000-0000-0000-0000-00000000000b'
          and old_data ->> 'role_id' = 'admin' and new_data ->> 'role_id' = 'manager'),
  'role change recorded with who, before and after');
select pg_temp.check(
  exists (select 1 from public.audit_logs where entity = 'employee_permission_overrides' and actor_id = '00000000-0000-0000-0000-00000000000b'),
  'permission override recorded');
select pg_temp.expect_denied('delete from public.audit_logs', 'delete audit log (even as database owner)');
select pg_temp.expect_denied('update public.audit_logs set action = $$x$$', 'edit audit log (even as database owner)');
select pg_temp.act_as('a');
select pg_temp.check((select count(*) from public.audit_logs) > 0, 'owner reads audit log');
reset role;

-- Settings
select pg_temp.check((select timezone from public.restaurant_settings) = 'Asia/Tbilisi', 'default timezone is Tbilisi');
do $$ begin
  update public.restaurant_settings set timezone = 'Mars/Base';
  raise exception 'FAIL: invalid timezone accepted';
exception when invalid_parameter_value then raise notice 'ok: invalid timezone rejected';
end $$;
