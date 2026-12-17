-- Adam: waiters take payment themselves (own orders only: lock_order checks ownership).
-- Owner can still switch it off per person on the Employees page.
insert into public.role_permissions (role_id, permission_id) values ('waiter', 'payments.take') on conflict do nothing;
