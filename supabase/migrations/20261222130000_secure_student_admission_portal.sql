-- Secure Student Portal identity mapping for private admission-letter access.
-- Auth users are provisioned only when an authorised officer approves a student registration.
create table if not exists public.cbt_student_portal_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  student_id uuid not null unique references public.cbt_candidates(id) on delete cascade,
  email text not null,
  status text not null default 'active' check (status in ('active','suspended')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists cbt_student_portal_profiles_email_idx
  on public.cbt_student_portal_profiles(lower(email));

alter table public.cbt_student_portal_profiles enable row level security;
revoke all on public.cbt_student_portal_profiles from anon, authenticated;
