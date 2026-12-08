alter table public.cbt_admin_profiles drop constraint if exists cbt_admin_profiles_role_check;
alter table public.cbt_admin_profiles add constraint cbt_admin_profiles_role_check
check (role in ('super_admin','admin','exam_officer','cbt_coordinator','admissions_officer','lecturer','department_admin'));