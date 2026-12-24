-- Official RICHEST academic grading format: C.A /30 + Semester Examination /70 = 100.
-- There are currently no published academic subject or aggregate result rows; preserve the existing assessment score row.
alter table public.cbt_academic_results
  alter column ca_max set default 30,
  alter column exam_max set default 70;
alter table public.cbt_subject_results
  alter column ca_max set default 30,
  alter column exam_max set default 70;

-- total_score is the sum of the two official components. Legacy classwork columns remain for compatibility only.
alter table public.cbt_academic_results drop column total_score;
alter table public.cbt_academic_results
  add column total_score numeric(6,2) generated always as (round(ca_score + exam_score, 2)) stored;

alter table public.cbt_academic_results
  add constraint cbt_academic_results_official_component_max_check check (ca_max = 30 and exam_max = 70);
alter table public.cbt_subject_results
  add constraint cbt_subject_results_official_component_max_check check (ca_max = 30 and exam_max = 70);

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
  pct := coalesce(new.ca_score, 0) + coalesce(new.exam_score, 0);
  select value into bands from public.cbt_settings where key = 'grade_bands';
  if jsonb_typeof(bands) = 'array' then
    for band in
      select value from jsonb_array_elements(bands) as item(value)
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

-- Update only the generated Academic Score Entry assessment pairs. Other separately-created CBT tests are untouched.
update public.cbt_assessments
set max_marks = 30, updated_at = now()
where assessment_type = 'Test (CA)'
  and title like 'Academic Score Entry — C/A · %'
  and max_marks <> 30;

update public.cbt_assessments
set max_marks = 70, updated_at = now()
where assessment_type = 'Semester Exam'
  and title like 'Academic Score Entry — Semester Exam · %'
  and max_marks <> 70;

-- Official grade boundaries from the College's photographed result form.
insert into public.cbt_settings(key,value)
values ('grade_bands',
 '[{"grade":"A","minimum":70,"remark":"PASS"},{"grade":"B","minimum":60,"remark":"PASS"},{"grade":"C","minimum":50,"remark":"PASS"},{"grade":"D","minimum":45,"remark":"PASS"},{"grade":"E","minimum":40,"remark":"PASS"},{"grade":"F","minimum":0,"remark":"FAIL"}]'::jsonb)
on conflict (key) do update set value = excluded.value, updated_at = now();
