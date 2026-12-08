-- Student self-registration, course/level subject choices and approved CBT credentials.
-- This is additive and does not modify the legacy Result Portal tables.
create table if not exists public.cbt_subjects (
 id uuid primary key default gen_random_uuid(),
 course_id uuid not null references public.cbt_courses(id) on delete cascade,
 subject_code text not null,
 subject_name text not null,
 level text not null check(level in ('100L','200L','300L')),
 academic_session text not null,
 semester text not null default 'First Semester',
 credit_units numeric(4,1) not null default 3 check(credit_units > 0 and credit_units <= 20),
 is_active boolean not null default true,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(course_id,level,academic_session,semester,subject_code)
);
create index if not exists cbt_subjects_registration_lookup_idx on public.cbt_subjects(course_id,level,academic_session,semester,is_active);
create table if not exists public.cbt_student_registrations (
 id uuid primary key default gen_random_uuid(),
 reg_no text not null unique,
 full_name text not null,
 course_id uuid not null references public.cbt_courses(id) on delete restrict,
 level text not null check(level in ('100L','200L','300L')),
 session text not null,
 academic_year text not null,
 phone_number text not null,
 email text not null,
 photo_url text not null default '',
 selected_subject_ids uuid[] not null default '{}'::uuid[],
 status text not null default 'pending' check(status in ('pending','approved','rejected')),
 review_note text not null default '',
 reviewed_by uuid references auth.users(id) on delete set null,
 reviewed_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists cbt_student_registrations_status_idx on public.cbt_student_registrations(status,created_at desc);
alter table public.cbt_candidates add column if not exists phone_number text not null default '';
alter table public.cbt_candidates add column if not exists email text not null default '';
alter table public.cbt_candidates add column if not exists password_hash text not null default '';
alter table public.cbt_candidates add column if not exists password_salt text not null default '';
create table if not exists public.cbt_candidate_subjects (
 id uuid primary key default gen_random_uuid(),
 candidate_id uuid not null references public.cbt_candidates(id) on delete cascade,
 subject_id uuid not null references public.cbt_subjects(id) on delete restrict,
 academic_session text not null,
 semester text not null,
 created_at timestamptz not null default now(),
 unique(candidate_id,subject_id,academic_session,semester)
);
create index if not exists cbt_candidate_subjects_candidate_idx on public.cbt_candidate_subjects(candidate_id,academic_session,semester);
alter table public.cbt_subjects enable row level security;
alter table public.cbt_student_registrations enable row level security;
alter table public.cbt_candidate_subjects enable row level security;
revoke all on public.cbt_subjects,public.cbt_student_registrations,public.cbt_candidate_subjects from anon,authenticated;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('cbt-student-photos','cbt-student-photos',true,3145728,array['image/jpeg','image/png','image/webp'])
on conflict(id) do update set public=true,file_size_limit=3145728,allowed_mime_types=array['image/jpeg','image/png','image/webp'];
drop policy if exists cbt_student_photos_public_read on storage.objects;
create policy cbt_student_photos_public_read on storage.objects for select to public using(bucket_id='cbt-student-photos');

alter table public.cbt_student_registrations add column if not exists semester text not null default 'First Semester';
drop policy if exists cbt_student_photos_anon_upload on storage.objects;
create policy cbt_student_photos_anon_upload on storage.objects for insert to anon with check(bucket_id='cbt-student-photos');
