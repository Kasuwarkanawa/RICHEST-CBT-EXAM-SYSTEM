-- RICHEST CBT portal recovery hardening.
-- Preserve the established cbt_* schema; do not create parallel courses/students tables.
-- Existing records were checked for duplicate student/assessment and student/subject keys.
create unique index if not exists cbt_assessment_scores_assessment_student_uidx
  on public.cbt_assessment_scores (assessment_id, student_id);

create unique index if not exists cbt_subject_results_student_subject_scope_uidx
  on public.cbt_subject_results (student_id, subject_id, academic_session, semester);

alter table public.cbt_assessment_scores
  add constraint cbt_assessment_scores_nonnegative_score
  check (score >= 0) not valid;
alter table public.cbt_assessment_scores
  validate constraint cbt_assessment_scores_nonnegative_score;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'officer-avatars',
  'officer-avatars',
  false,
  4194304,
  array['image/jpeg','image/png','image/webp']
)
on conflict (id) do update
set name = excluded.name,
    public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;
