alter table public.cbt_admin_profiles drop constraint if exists cbt_admin_profiles_status_check;
alter table public.cbt_admin_profiles add constraint cbt_admin_profiles_status_check check (status = any (array['active','pending','suspended','rejected']));
