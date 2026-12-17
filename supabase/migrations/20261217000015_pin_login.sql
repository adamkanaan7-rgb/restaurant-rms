-- 4-digit PIN login. A PIN only works on a device the owner/manager allowed
-- (random cookie, stored here as a sha256 hash), so nobody on the internet can guess PINs.
-- PINs live in the private schema (not reachable through the API), bcrypt-hashed.
create extension if not exists pgcrypto with schema extensions;

create table private.employee_pins (
  employee_id uuid primary key references public.employees(id),
  pin_hash    text not null,
  updated_at  timestamptz not null default now()
);
create table private.pin_devices (
  token_hash text primary key,
  created_by uuid not null references public.employees(id),
  created_at timestamptz not null default now()
);
create table private.pin_failures (
  token_hash text not null,
  at         timestamptz not null default now()
);

-- Set a PIN: your own, or (with employees.manage) someone below your role. Owners: anyone.
create function public.set_pin(p_employee uuid, p_pin text) returns void
language plpgsql security definer set search_path = '' as $$
declare my smallint := private.my_rank();
begin
  if my is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_employee <> auth.uid() then
    perform private.require('employees.manage');
    if my is distinct from private.role_rank('owner') and
       (select private.role_rank(role_id) from public.employees where id = p_employee) >= my then
      raise exception 'You can only manage employees below your own role' using errcode = '42501';
    end if;
  end if;
  if p_pin is null or p_pin !~ '^\d{4}$' then raise exception 'PIN must be 4 digits' using errcode = '23514'; end if;
  if exists (select 1 from private.employee_pins where employee_id <> p_employee
             and pin_hash = extensions.crypt(p_pin, pin_hash)) then
    raise exception 'This PIN is already used by someone else' using errcode = '23505';
  end if;
  insert into private.employee_pins (employee_id, pin_hash) values (p_employee, extensions.crypt(p_pin, extensions.gen_salt('bf', 8)))
  on conflict (employee_id) do update set pin_hash = excluded.pin_hash, updated_at = now();
end $$;

-- Who has a PIN (to show "PIN set" in the list), without exposing hashes.
create function public.employees_with_pin() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select employee_id from private.employee_pins where public.has_permission('employees.view')
$$;

-- Allow PIN login on this device. The server keeps the token in an httpOnly cookie.
create function public.register_pin_device(p_token_hash text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require('employees.manage');
  if p_token_hash !~ '^[0-9a-f]{64}$' then raise exception 'Bad token' using errcode = '22023'; end if;
  insert into private.pin_devices (token_hash, created_by) values (p_token_hash, auth.uid()) on conflict do nothing;
end $$;

create function public.is_pin_device(p_token_hash text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.pin_devices where token_hash = p_token_hash)
$$;

-- Server-only (secret key): PIN -> active employee id, on an allowed device.
-- 5 wrong PINs on a device = that device waits 5 minutes.
create function public.pin_login_lookup(p_token_hash text, p_pin text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare found uuid;
begin
  if not exists (select 1 from private.pin_devices where token_hash = p_token_hash) then
    raise exception 'Device not allowed' using errcode = '42501';
  end if;
  if (select count(*) from private.pin_failures where token_hash = p_token_hash and at > now() - interval '5 minutes') >= 5 then
    raise exception 'Too many wrong PINs. Wait 5 minutes.' using errcode = '42501';
  end if;
  delete from private.pin_failures where at < now() - interval '1 day';
  select p.employee_id into found from private.employee_pins p join public.employees e on e.id = p.employee_id
  where e.is_active and p_pin ~ '^\d{4}$' and p.pin_hash = extensions.crypt(p_pin, p.pin_hash);
  if found is null then
    insert into private.pin_failures (token_hash) values (p_token_hash);
  else
    delete from private.pin_failures where token_hash = p_token_hash;
  end if;
  return found;
end $$;

revoke execute on function public.set_pin(uuid, text), public.employees_with_pin(), public.register_pin_device(text),
  public.is_pin_device(text), public.pin_login_lookup(text, text) from public, anon, authenticated;
grant execute on function public.set_pin(uuid, text), public.employees_with_pin(), public.register_pin_device(text) to authenticated;
-- is_pin_device only says if a 64-hex token is allowed: safe for the login page (anon) to ask.
grant execute on function public.is_pin_device(text) to anon, authenticated, service_role;
grant execute on function public.pin_login_lookup(text, text) to service_role;
