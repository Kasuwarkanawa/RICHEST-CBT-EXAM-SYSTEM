-- Students Results Management foundation
-- Reuses the existing RICHEST candidate, course, subject, assessment and result records.
-- All privileged writes are performed by the authenticated Edge Function, never by browser service keys.

alter table public.cbt_assessments
  add column if not exists result_component text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'cbt_assessments_result_component_check') then
    alter table public.cbt_assessments
      add constraint cbt_assessments_result_component_check
      check (result_component is null or result_component in ('CLASSWORK','CA1','CA2','EXAM'));
  end if;
end $$;

update public.cbt_assessments
set result_component = case
  when lower(title) ~ '(ca[[:space:]_-]*1|first[[:space:]]+ca)' then 'CA1'
  when lower(title) ~ '(ca[[:space:]_-]*2|second[[:space:]]+ca)' then 'CA2'
  when lower(title) ~ '(semester[[:space:]]+exam|final[[:space:]]+exam|exam)' then 'EXAM'
  when lower(title) like '%classwork%' then 'CLASSWORK'
  else result_component
end
where result_component is null;

alter table public.cbt_academic_results
  add column if not exists ca1_score numeric(8,2) not null default 0,
  add column if not exists ca1_max numeric(8,2) not null default 0,
  add column if not exists ca2_score numeric(8,2) not null default 0,
  add column if not exists ca2_max numeric(8,2) not null default 0,
  add column if not exists affective_ratings jsonb not null default '{}'::jsonb,
  add column if not exists psychomotor_ratings jsonb not null default '{}'::jsonb,
  add column if not exists teacher_remarks text not null default '',
  add column if not exists principal_remarks text not null default '',
  add column if not exists is_locked boolean not null default false,
  add column if not exists submitted_at timestamptz,
  add column if not exists approved_by uuid,
  add column if not exists approved_at timestamptz,
  add column if not exists locked_at timestamptz,
  add column if not exists class_position integer,
  add column if not exists subject_position integer;

create table if not exists public.cbt_subject_teacher_allocations (
  id uuid primary key default gen_random_uuid(),
  teacher_user_id uuid not null references public.cbt_admin_profiles(user_id) on delete cascade,
  subject_id uuid not null references public.cbt_subjects(id) on delete cascade,
  course_id uuid not null references public.cbt_courses(id) on delete cascade,
  level text not null check (level in ('100L','200L','300L')),
  academic_session text not null,
  semester text not null default 'First Semester',
  is_active boolean not null default true,
  allocated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (teacher_user_id, subject_id, level, academic_session, semester)
);

create table if not exists public.cbt_result_checker_pins (
  id uuid primary key default gen_random_uuid(),
  pin_hash text not null,
  pin_salt text not null,
  pin_last4 text not null,
  academic_session text not null,
  level text,
  course_id uuid references public.cbt_courses(id) on delete set null,
  max_uses integer not null default 1 check (max_uses between 1 and 100),
  use_count integer not null default 0 check (use_count >= 0),
  expires_at timestamptz,
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

create index if not exists cbt_subject_teacher_allocations_scope_idx
  on public.cbt_subject_teacher_allocations (teacher_user_id, course_id, level, academic_session, semester)
  where is_active = true;
create index if not exists cbt_result_checker_pins_lookup_idx
  on public.cbt_result_checker_pins (pin_last4, is_active, expires_at);
create index if not exists cbt_academic_results_published_scope_idx
  on public.cbt_academic_results (academic_session, level, course_id, status);
create index if not exists cbt_assessment_scores_student_assessment_idx
  on public.cbt_assessment_scores (student_id, assessment_id);

alter table public.cbt_subject_teacher_allocations enable row level security;
alter table public.cbt_result_checker_pins enable row level security;

revoke all on public.cbt_subject_teacher_allocations from anon, authenticated;
revoke all on public.cbt_result_checker_pins from anon, authenticated;
grant all on public.cbt_subject_teacher_allocations to service_role;
grant all on public.cbt_result_checker_pins to service_role;

comment on table public.cbt_subject_teacher_allocations is
  'Teacher-to-subject/class/session assignments used by the RICHEST Results Management access checks.';
comment on table public.cbt_result_checker_pins is
  'One-time or limited-use result checker PINs. Plaintext PINs are never stored.';
