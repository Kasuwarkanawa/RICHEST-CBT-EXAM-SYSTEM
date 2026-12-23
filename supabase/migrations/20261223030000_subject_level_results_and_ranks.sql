alter table public.cbt_subject_results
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
  add column if not exists subject_position integer;

create index if not exists cbt_subject_results_published_scope_idx
  on public.cbt_subject_results(subject_id, course_id, level, academic_session, semester, status);
create index if not exists cbt_subject_results_student_published_idx
  on public.cbt_subject_results(student_id, status, academic_session);