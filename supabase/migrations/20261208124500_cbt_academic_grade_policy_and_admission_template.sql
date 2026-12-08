-- RICHEST approved grade boundaries and configurable admission letter template.
-- No grade thresholds are assumed; the Super Admin supplies the College-approved scale.
alter table public.cbt_academic_results alter column grade drop not null;
alter table public.cbt_academic_results alter column grade drop default;

create or replace function public.cbt_set_academic_grade()
returns trigger language plpgsql set search_path = ''
as $$
declare pct numeric; bands jsonb; band jsonb; selected_grade text := null;
begin
 pct:=case when (new.classwork_max+new.ca_max+new.exam_max)>0
  then 100*(new.classwork_score+new.ca_score+new.exam_score)/(new.classwork_max+new.ca_max+new.exam_max) else 0 end;
 select value into bands from public.cbt_settings where key='grade_bands';
 if jsonb_typeof(bands)='array' then
  for band in select value from jsonb_array_elements(bands) as item(value)
   where value ? 'grade' and value ? 'minimum'
   order by (value->>'minimum')::numeric desc
  loop
   if pct >= (band->>'minimum')::numeric then selected_grade:=band->>'grade'; exit; end if;
  end loop;
 end if;
 new.grade:=selected_grade; new.updated_at:=now(); return new;
end; $$;

insert into public.cbt_settings(key,value) values ('admission_template',
 '{"title":"OFFER OF ADMISSION","openingLine":"We are pleased to offer you admission into the programme stated below at Hajiya Rakiya Gerawa College of Health Science and Technology, Kano.","body":"Please comply with the College registration requirements and academic regulations. We congratulate you on this offer and wish you success in your studies.","signatoryName":"The Registrar","signatoryTitle":"Registrar"}'::jsonb)
on conflict(key) do nothing;

create or replace function public.cbt_refresh_draft_grades()
returns trigger language plpgsql set search_path = ''
as $$
begin
 if new.key='grade_bands' then
  update public.cbt_academic_results set classwork_score=classwork_score where status='Draft';
 end if;
 return new;
end; $$;
drop trigger if exists cbt_settings_refresh_grades on public.cbt_settings;
create trigger cbt_settings_refresh_grades after insert or update on public.cbt_settings
for each row execute function public.cbt_refresh_draft_grades();
