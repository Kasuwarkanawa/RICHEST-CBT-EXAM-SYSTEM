-- Academic score-entry assessment pairs and atomic score persistence.
-- These rows are academic-only: empty question sets and not_requested package status
-- prevent them from being approved or generated as CBT examination packages.

insert into public.cbt_assessments
  (title, assessment_type, course_id, level, academic_session, semester, max_marks,
   status, instructions, cbt_questions, cbt_package_status, shuffle_questions,
   shuffle_options, max_attempts, result_component, subject_id, created_by, updated_at)
select
  'Academic Score Entry — C/A · ' || coalesce(nullif(s.subject_code,''), s.id::text),
  'Test (CA)', s.course_id, s.level, '2025/2026', s.semester, 20,
  'Active', 'Academic score entry only. This record is not a CBT package or student exam.',
  '[]'::jsonb, 'not_requested', false, false, 1, null, s.id, null, now()
from public.cbt_subjects s
where s.is_active = true
  and s.level in ('100L','200L','300L')
  and s.academic_session in ('All Sessions','2025/2026')
  and not exists (
    select 1 from public.cbt_assessments a
    where a.subject_id = s.id
      and a.course_id = s.course_id
      and a.level = s.level
      and a.academic_session = '2025/2026'
      and a.semester = s.semester
      and a.assessment_type = 'Test (CA)'
      and a.title like 'Academic Score Entry%'
  );

insert into public.cbt_assessments
  (title, assessment_type, course_id, level, academic_session, semester, max_marks,
   status, instructions, cbt_questions, cbt_package_status, shuffle_questions,
   shuffle_options, max_attempts, result_component, subject_id, created_by, updated_at)
select
  'Academic Score Entry — Semester Exam · ' || coalesce(nullif(s.subject_code,''), s.id::text),
  'Semester Exam', s.course_id, s.level, '2025/2026', s.semester, 80,
  'Active', 'Academic score entry only. This record is not a CBT package or student exam.',
  '[]'::jsonb, 'not_requested', false, false, 1, 'EXAM', s.id, null, now()
from public.cbt_subjects s
where s.is_active = true
  and s.level in ('100L','200L','300L')
  and s.academic_session in ('All Sessions','2025/2026')
  and not exists (
    select 1 from public.cbt_assessments a
    where a.subject_id = s.id
      and a.course_id = s.course_id
      and a.level = s.level
      and a.academic_session = '2025/2026'
      and a.semester = s.semester
      and a.assessment_type = 'Semester Exam'
      and a.title like 'Academic Score Entry%'
  );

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
  if p_ca_score is null or p_exam_score is null or p_ca_score < 0 or p_ca_score > 20
     or p_exam_score < 0 or p_exam_score > 80 then
    raise exception 'Marks must be within C/A 0-20 and Exam 0-80.';
  end if;

  select * into ca_row from public.cbt_assessments where id = p_ca_assessment_id;
  select * into exam_row from public.cbt_assessments where id = p_exam_assessment_id;

  if ca_row.id is null or exam_row.id is null
     or ca_row.assessment_type <> 'Test (CA)'
     or exam_row.assessment_type <> 'Semester Exam'
     or ca_row.max_marks <> 20 or exam_row.max_marks <> 80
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
