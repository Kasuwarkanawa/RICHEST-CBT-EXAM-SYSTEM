alter table public.cbt_admin_profiles
  add column if not exists staff_id text,
  add column if not exists phone text not null default '',
  add column if not exists photo_path text,
  add column if not exists assigned_levels text[] not null default array['100L','200L','300L']::text[];

create unique index if not exists cbt_admin_profiles_staff_id_unique
  on public.cbt_admin_profiles (lower(staff_id))
  where staff_id is not null and length(trim(staff_id)) > 0;

create table if not exists public.cbt_exam_officer_assignments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.cbt_admin_profiles(user_id) on delete cascade,
  course_id uuid not null references public.cbt_courses(id) on delete restrict,
  level text not null check (level in ('100L','200L','300L')),
  created_at timestamptz not null default now(),
  unique(user_id, course_id, level)
);
create index if not exists cbt_exam_officer_assignments_user_idx on public.cbt_exam_officer_assignments(user_id);
create index if not exists cbt_exam_officer_assignments_course_level_idx on public.cbt_exam_officer_assignments(course_id, level);
alter table public.cbt_exam_officer_assignments enable row level security;
revoke all on public.cbt_exam_officer_assignments from anon, authenticated;
grant all on public.cbt_exam_officer_assignments to service_role;

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('officer-avatars','officer-avatars',false,5242880,array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=false,file_size_limit=5242880,allowed_mime_types=array['image/jpeg','image/png','image/webp'];