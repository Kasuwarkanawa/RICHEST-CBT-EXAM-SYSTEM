-- Correct the official RICHEST result schema to match the approved 20/80 scoring policy.
-- The active score-entry workflow already validates C/A 0-20 and Exam 0-80.
-- Current production result tables are empty; fail safely if legacy data exceeds the official limits.
do $$
begin
  if exists (
    select 1 from public.cbt_academic_results
    where ca_score > 20 or exam_score > 80
  ) then
    raise exception 'Cannot apply 20/80 policy: cbt_academic_results contains scores outside the official limits. Reconcile records first.';
  end if;

  if exists (
    select 1 from public.cbt_subject_results
    where ca_score > 20 or exam_score > 80
  ) then
    raise exception 'Cannot apply 20/80 policy: cbt_subject_results contains scores outside the official limits. Reconcile records first.';
  end if;
end;
$$;

alter table public.cbt_academic_results
  alter column ca_max set default 20,
  alter column exam_max set default 80;

alter table public.cbt_subject_results
  alter column ca_max set default 20,
  alter column exam_max set default 80;

alter table public.cbt_academic_results
  drop constraint if exists cbt_academic_results_official_component_max_check;

alter table public.cbt_subject_results
  drop constraint if exists cbt_subject_results_official_component_max_check;

alter table public.cbt_academic_results
  add constraint cbt_academic_results_official_component_max_check
  check (ca_max = 20 and exam_max = 80);

alter table public.cbt_subject_results
  add constraint cbt_subject_results_official_component_max_check
  check (ca_max = 20 and exam_max = 80);

comment on column public.cbt_academic_results.classwork_score is
  'Legacy compatibility field; official RICHEST total uses C/A 20 plus Exam 80 only.';
comment on column public.cbt_subject_results.classwork_score is
  'Legacy compatibility field; official RICHEST total uses C/A 20 plus Exam 80 only.';
