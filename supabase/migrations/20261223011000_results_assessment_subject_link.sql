alter table public.cbt_assessments
  add column if not exists subject_id uuid references public.cbt_subjects(id) on delete set null;
create index if not exists cbt_assessments_subject_scope_idx
  on public.cbt_assessments(subject_id, level, academic_session, semester);