-- Reassert the College-approved RICHEST assessment policy: C/A 30 + Exam 70 = 100.
-- The prior 20/80 correction superseded the earlier 30/70 migration. This migration
-- deliberately preserves recorded marks and refuses to proceed if any stored score
-- would exceed the approved component maximums.

do $$
begin
  if exists (
    select 1 from public.cbt_academic_results
    where ca_score > 30 or exam_score > 70
  ) then
    raise exception 'Cannot apply 30/70 policy: cbt_academic_results contains scores outside the approved limits. Reconcile those records first.';
  end if;

  if exists (
    select 1 from public.cbt_subject_results
    where ca_score > 30 or exam_score > 70
  ) then
    raise exception 'Cannot apply 30/70 policy: cbt_subject_results contains scores outside the approved limits. Reconcile those records first.';
  end if;

  if exists (
    select 1
    from public.cbt_assessment_scores s
    join public.cbt_assessments a on a.id = s.assessment_id
    where a.title like 'Academic Score Entry%'
      and (
        (a.assessment_type = 'Test (CA)' and s.score > 30)
        or (a.assessment_type = 'Semester Exam' and s.score > 70)
      )
  ) then
    raise exception 'Cannot apply 30/70 policy: an Academic Score Entry mark exceeds its approved component maximum. Reconcile the score before changing the assessment maximum.';
  end if;
end;
$$;


-- Keep the persisted overall total and grade derived from the official 30/70 components.
create or replace function public.cbt_set_academic_grade()
returns trigger
language plpgsql
set search_path = ''
as $function$
declare
  pct numeric;
  bands jsonb;
  band jsonb;
  selected_grade text := null;
begin
  new.total_score := coalesce(new.ca_score, 0) + coalesce(new.exam_score, 0);
  pct := new.total_score;

  select value into bands
  from public.cbt_settings
  where key = 'grade_bands';

  if jsonb_typeof(bands) = 'array' then
    for band in
      select value
      from jsonb_array_elements(bands) as item(value)
      where value ? 'grade' and value ? 'minimum'
      order by (value->>'minimum')::numeric desc
    loop
      if pct >= (band->>'minimum')::numeric then
        selected_grade := band->>'grade';
        exit;
      end if;
    end loop;
  end if;

  new.grade := selected_grade;
  new.updated_at := now();
  return new;
end;
$function$;

alter table public.cbt_academic_results
  alter column ca_max set default 30,
  alter column exam_max set default 70;

alter table public.cbt_subject_results
  alter column ca_max set default 30,
  alter column exam_max set default 70;

alter table public.cbt_academic_results
  drop constraint if exists cbt_academic_results_official_component_max_check;

alter table public.cbt_subject_results
  drop constraint if exists cbt_subject_results_official_component_max_check;

alter table public.cbt_academic_results
  add constraint cbt_academic_results_official_component_max_check
  check (ca_max = 30 and exam_max = 70);

alter table public.cbt_subject_results
  add constraint cbt_subject_results_official_component_max_check
  check (ca_max = 30 and exam_max = 70);

-- Only the system-generated academic score-entry pairs are changed.
-- Existing score values are retained; the guard above ensures none are truncated.
update public.cbt_assessments
set max_marks = 30, updated_at = now()
where assessment_type = 'Test (CA)'
  and title like 'Academic Score Entry%'
  and max_marks <> 30;

update public.cbt_assessments
set max_marks = 70, updated_at = now()
where assessment_type = 'Semester Exam'
  and title like 'Academic Score Entry%'
  and max_marks <> 70;

create or replace function public.richest_save_academic_score_pair(
  p_ca_assessment_id uuid,
  p_exam_assessment_id uuid,
  p_student_id uuid,
  p_ca_score numeric,
  p_exam_score numeric,
  p_actor_id uuid,
  p_remarks text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  ca_row public.cbt_assessments%rowtype;
  exam_row public.cbt_assessments%rowtype;
begin
  if p_ca_score is null or p_exam_score is null
     or p_ca_score < 0 or p_ca_score > 30
     or p_exam_score < 0 or p_exam_score > 70 then
    raise exception 'Marks must be within C/A 0-30 and Exam 0-70.';
  end if;

  select * into ca_row from public.cbt_assessments where id = p_ca_assessment_id;
  select * into exam_row from public.cbt_assessments where id = p_exam_assessment_id;

  if ca_row.id is null or exam_row.id is null
     or ca_row.assessment_type <> 'Test (CA)'
     or exam_row.assessment_type <> 'Semester Exam'
     or ca_row.max_marks <> 30 or exam_row.max_marks <> 70
     or ca_row.subject_id is null or ca_row.subject_id <> exam_row.subject_id
     or ca_row.course_id <> exam_row.course_id
     or ca_row.level <> exam_row.level
     or ca_row.academic_session <> exam_row.academic_session
     or ca_row.semester <> exam_row.semester
     or ca_row.title not like 'Academic Score Entry%'
     or exam_row.title not like 'Academic Score Entry%' then
    raise exception 'Invalid academic C/A and Exam assessment pair.';
  end if;

  insert into public.cbt_assessment_scores
    (assessment_id, student_id, score, remarks, entered_by, updated_at)
  values
    (p_ca_assessment_id, p_student_id, p_ca_score, coalesce(p_remarks,''), p_actor_id, now()),
    (p_exam_assessment_id, p_student_id, p_exam_score, coalesce(p_remarks,''), p_actor_id, now())
  on conflict (assessment_id, student_id) do update
    set score = excluded.score,
        remarks = excluded.remarks,
        entered_by = excluded.entered_by,
        updated_at = now();

  return jsonb_build_object('saved', true, 'assessment_ids', jsonb_build_array(p_ca_assessment_id,p_exam_assessment_id));
end;
$$;

revoke all on function public.richest_save_academic_score_pair(uuid,uuid,uuid,numeric,numeric,uuid,text) from public;
revoke all on function public.richest_save_academic_score_pair(uuid,uuid,uuid,numeric,numeric,uuid,text) from anon, authenticated;
grant execute on function public.richest_save_academic_score_pair(uuid,uuid,uuid,numeric,numeric,uuid,text) to service_role;

comment on column public.cbt_academic_results.classwork_score is
  'Legacy compatibility field; official RICHEST total uses C/A 30 plus Exam 70 only.';
comment on column public.cbt_subject_results.classwork_score is
  'Legacy compatibility field; official RICHEST total uses C/A 30 plus Exam 70 only.';
comment on column public.cbt_academic_results.total_score is
  'Generated official total: C/A score plus Semester Examination score, out of 100.';
comment on column public.cbt_subject_results.total_score is
  'Official subject total: C/A score plus Semester Examination score, out of 100.';
