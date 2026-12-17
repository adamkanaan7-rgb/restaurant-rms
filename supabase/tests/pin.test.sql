-- PIN login: who may set PINs, unique PINs, device allow-list, lockout, server-only lookup.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000000081', 'pin-owner@test'),
  ('00000000-0000-0000-0000-000000000082', 'pin-manager@test'),
  ('00000000-0000-0000-0000-000000000083', 'pin-waiter@test');
insert into public.employees (id, full_name, role_id) values
  ('00000000-0000-0000-0000-000000000081', 'PIN Owner', 'owner'),
  ('00000000-0000-0000-0000-000000000082', 'PIN Manager', 'manager'),
  ('00000000-0000-0000-0000-000000000083', 'PIN Waiter', 'waiter');

create function pg_temp.act_as(id text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000' || id)::text, false);
  set role authenticated;
end $$;
create function pg_temp.expect_denied(sql text, label text) returns void language plpgsql as $$
begin
  execute sql;
  raise exception 'FAIL (should be denied): %', label;
exception when insufficient_privilege or check_violation or unique_violation or invalid_parameter_value then
  raise notice 'ok: % denied (%)', label, sqlerrm;
end $$;
create function pg_temp.check(ok boolean, label text) returns void language plpgsql as $$
begin
  if not coalesce(ok, false) then raise exception 'FAIL: %', label; end if;
  raise notice 'ok: %', label;
end $$;
\set dev '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''
\set bad '''bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'''

select pg_temp.act_as('81');
select public.set_pin('00000000-0000-0000-0000-000000000081', '1111');
select public.set_pin('00000000-0000-0000-0000-000000000083', '4444');
select pg_temp.expect_denied($$select public.set_pin('00000000-0000-0000-0000-000000000082', '4444')$$, 'PIN already used');
select pg_temp.expect_denied($$select public.set_pin('00000000-0000-0000-0000-000000000082', '12a4')$$, 'PIN not 4 digits');
select public.register_pin_device(:dev);
select pg_temp.expect_denied($$select public.pin_login_lookup('x', '1111')$$, 'browser user calls lookup');
select pg_temp.check((select count(*) from public.employees_with_pin()) = 2, 'owner sees who has a PIN');
reset role;

select pg_temp.act_as('82');
select pg_temp.expect_denied($$select public.set_pin('00000000-0000-0000-0000-000000000081', '2222')$$, 'manager sets owner PIN');
select pg_temp.expect_denied($$select public.set_pin('00000000-0000-0000-0000-000000000083', '5555')$$, 'manager without employees.manage sets waiter PIN');
select public.set_pin('00000000-0000-0000-0000-000000000082', '2222');
reset role;

select pg_temp.act_as('83');
select public.set_pin('00000000-0000-0000-0000-000000000083', '4444');
select pg_temp.expect_denied($$select public.set_pin('00000000-0000-0000-0000-000000000082', '3333')$$, 'waiter sets manager PIN');
select pg_temp.expect_denied($$select public.register_pin_device(repeat('c', 64))$$, 'waiter allows a device');
reset role;

set role service_role;
select pg_temp.check(public.pin_login_lookup(:dev, '4444') = '00000000-0000-0000-0000-000000000083', 'PIN 4444 = waiter');
select pg_temp.check(public.pin_login_lookup(:dev, '1111') = '00000000-0000-0000-0000-000000000081', 'PIN 1111 = owner');
select pg_temp.expect_denied($$select public.pin_login_lookup('bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', '1111')$$, 'unknown device');
select pg_temp.check(public.pin_login_lookup(:dev, '9999') is null, 'wrong PIN');
select public.pin_login_lookup(:dev, '9998'), public.pin_login_lookup(:dev, '9997'), public.pin_login_lookup(:dev, '9996'), public.pin_login_lookup(:dev, '9995');
select pg_temp.expect_denied($$select public.pin_login_lookup('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', '1111')$$, '6th try after 5 wrong PINs');
reset role;
select set_config('request.jwt.claims', '', false);
update public.employees set is_active = false where id = '00000000-0000-0000-0000-000000000083';
delete from private.pin_failures;
set role service_role;
select pg_temp.check(public.pin_login_lookup(:dev, '4444') is null, 'inactive employee cannot use PIN');
reset role;
