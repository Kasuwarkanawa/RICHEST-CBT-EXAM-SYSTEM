create table if not exists public.cbt_staff_invites (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  role text not null check (role in ('cbt_coordinator','admissions_officer','lecturer','department_admin','provost')),
  assigned_department text,
  assigned_course_id uuid references public.cbt_courses(id) on delete set null,
  assigned_levels text[] not null default array['100L','200L','300L'],
  permissions jsonb not null default '{}'::jsonb,
  created_by uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists cbt_staff_invites_active_idx on public.cbt_staff_invites (expires_at) where used_at is null and revoked_at is null;
alter table public.cbt_staff_invites enable row level security;
revoke all on public.cbt_staff_invites from anon, authenticated;
grant all on public.cbt_staff_invites to service_role;
alter table public.cbt_admin_profiles drop constraint if exists cbt_admin_profiles_role_check;
alter table public.cbt_admin_profiles add constraint cbt_admin_profiles_role_check check (role = any (array['super_admin','admin','exam_officer','cbt_coordinator','admissions_officer','lecturer','department_admin','provost']));
alter table public.cbt_admin_profiles drop constraint if exists cbt_admin_profiles_status_check;
alter table public.cbt_admin_profiles add constraint cbt_admin_profiles_status_check check (status = any (array['active','pending','suspended','rejected']));
