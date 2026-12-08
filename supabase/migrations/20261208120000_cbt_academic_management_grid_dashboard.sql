-- RICHEST CBT academic management schema. The existing Result Portal tables are preserved.
create table if not exists public.cbt_courses (
 id uuid primary key default gen_random_uuid(), code text not null unique, name text not null unique,
 department text not null default 'Health Science and Technology', description text not null default '',
 levels text[] not null default array['100L','200L','300L']::text[], is_active boolean not null default true,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
alter table public.cbt_admin_profiles
 add column if not exists display_name text not null default '',
 add column if not exists assigned_department text not null default '',
 add column if not exists assigned_course_id uuid references public.cbt_courses(id) on delete set null,
 add column if not exists status text not null default 'active',
 add column if not exists permissions jsonb not null default '{}'::jsonb;
alter table public.cbt_admin_profiles drop constraint if exists cbt_admin_profiles_role_check;
alter table public.cbt_admin_profiles add constraint cbt_admin_profiles_role_check check (role in ('super_admin','admin','exam_officer','cbt_coordinator','admissions_officer','lecturer'));
alter table public.cbt_admin_profiles drop constraint if exists cbt_admin_profiles_status_check;
alter table public.cbt_admin_profiles add constraint cbt_admin_profiles_status_check check (status in ('active','suspended'));
create table if not exists public.cbt_assessments (
 id uuid primary key default gen_random_uuid(), title text not null,
 assessment_type text not null check (assessment_type in ('Classwork','Test (CA)','Semester Exam')),
 course_id uuid not null references public.cbt_courses(id) on delete restrict,
 level text not null check (level in ('100L','200L','300L')), academic_session text not null,
 semester text not null default 'First Semester', duration_minutes integer check (duration_minutes is null or duration_minutes between 1 and 600),
 max_marks numeric(7,2) not null default 100 check (max_marks > 0 and max_marks <= 1000),
 status text not null default 'Scheduled' check (status in ('Active','Scheduled','Closed')),
 starts_at timestamptz, ends_at timestamptz, instructions text not null default '',
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists cbt_assessments_course_level_idx on public.cbt_assessments(course_id,level,academic_session,semester);
create index if not exists cbt_assessments_status_idx on public.cbt_assessments(status);
create table if not exists public.cbt_assessment_scores (
 id uuid primary key default gen_random_uuid(), assessment_id uuid not null references public.cbt_assessments(id) on delete cascade,
 student_id uuid not null references public.cbt_candidates(id) on delete cascade, score numeric(7,2) not null check (score>=0),
 remarks text not null default '', entered_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(assessment_id,student_id)
);
create index if not exists cbt_assessment_scores_student_idx on public.cbt_assessment_scores(student_id);
create table if not exists public.cbt_academic_results (
 id uuid primary key default gen_random_uuid(), student_id uuid not null references public.cbt_candidates(id) on delete cascade,
 course_id uuid not null references public.cbt_courses(id) on delete restrict,
 level text not null check (level in ('100L','200L','300L')), academic_session text not null, semester text not null,
 classwork_score numeric(7,2) not null default 0 check(classwork_score>=0), classwork_max numeric(7,2) not null default 10 check(classwork_max>0),
 ca_score numeric(7,2) not null default 0 check(ca_score>=0), ca_max numeric(7,2) not null default 20 check(ca_max>0),
 exam_score numeric(7,2) not null default 0 check(exam_score>=0), exam_max numeric(7,2) not null default 70 check(exam_max>0),
 total_score numeric(6,2) generated always as (case when classwork_max+ca_max+exam_max>0 then round(100*(classwork_score+ca_score+exam_score)/(classwork_max+ca_max+exam_max),2) else 0 end) stored,
 grade text not null default 'F' check(grade in ('A','B','C','D','E','F')),
 status text not null default 'Draft' check(status in ('Draft','Published')), published_at timestamptz,
 remarks text not null default '', updated_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(student_id,course_id,level,academic_session,semester),
 check(classwork_score<=classwork_max),check(ca_score<=ca_max),check(exam_score<=exam_max)
);
create index if not exists cbt_academic_results_student_idx on public.cbt_academic_results(student_id,academic_session,semester);
create index if not exists cbt_academic_results_status_idx on public.cbt_academic_results(status);
create or replace function public.cbt_set_academic_grade() returns trigger language plpgsql set search_path='' as $$
declare pct numeric;
begin
 pct:=case when (new.classwork_max+new.ca_max+new.exam_max)>0 then 100*(new.classwork_score+new.ca_score+new.exam_score)/(new.classwork_max+new.ca_max+new.exam_max) else 0 end;
 new.grade:=case when pct>=70 then 'A' when pct>=60 then 'B' when pct>=50 then 'C' when pct>=45 then 'D' when pct>=40 then 'E' else 'F' end;
 new.updated_at:=now(); return new;
end; $$;
drop trigger if exists cbt_academic_grade_trigger on public.cbt_academic_results;
create trigger cbt_academic_grade_trigger before insert or update of classwork_score,classwork_max,ca_score,ca_max,exam_score,exam_max on public.cbt_academic_results for each row execute function public.cbt_set_academic_grade();
create table if not exists public.cbt_admission_letters (
 id uuid primary key default gen_random_uuid(), reference_no text not null unique,
 student_id uuid not null references public.cbt_candidates(id) on delete restrict,
 course_id uuid not null references public.cbt_courses(id) on delete restrict,
 entry_level text not null check(entry_level in ('100L','200L','300L')), academic_session text not null,
 letter_date date not null default current_date, signatory_name text not null default 'The Registrar',
 signatory_title text not null default 'Registrar', status text not null default 'Issued' check(status in ('Draft','Issued','Revoked')),
 template_data jsonb not null default '{}'::jsonb, created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now()
);
create index if not exists cbt_admission_letters_student_idx on public.cbt_admission_letters(student_id);
update public.cbt_admin_profiles set role='super_admin',status='active',display_name=coalesce(nullif(display_name,''),'RICHEST Super Administrator'),
 permissions='{"students":true,"courses":true,"assessments":true,"results":true,"admissions":true,"admins":true,"settings":true,"cbt":true}'::jsonb
where user_id='7f755094-42fa-49e4-ad95-37608a81deac';
insert into public.cbt_courses(code,name,department,description) values
 ('CHEW','Community Health Extension Worker','Community Health','Community health extension training'),
 ('EHT','Environmental Health Technology','Environmental Health','Environmental health technology training'),
 ('HIM','Health Information Management','Health Information','Health information management training'),
 ('MLT','Medical Laboratory Technician','Medical Laboratory','Medical laboratory technician training'),
 ('PT','Pharmacy Technician','Pharmacy','Pharmacy technician training'),
 ('PHT','Public Health Technology','Public Health','Public health technology training')
on conflict(code) do nothing;
alter table public.cbt_courses enable row level security;
alter table public.cbt_assessments enable row level security;
alter table public.cbt_assessment_scores enable row level security;
alter table public.cbt_academic_results enable row level security;
alter table public.cbt_admission_letters enable row level security;
alter table public.cbt_candidates enable row level security;
alter table public.cbt_admin_profiles enable row level security;
revoke all on public.cbt_courses,public.cbt_assessments,public.cbt_assessment_scores,public.cbt_academic_results,public.cbt_admission_letters from anon;
grant select on public.cbt_admin_profiles,public.cbt_courses,public.cbt_candidates,public.cbt_exams,public.cbt_assessments,public.cbt_assessment_scores,public.cbt_academic_results,public.cbt_admission_letters to authenticated;
drop policy if exists cbt_admins_read_own_profile on public.cbt_admin_profiles;
create policy cbt_admins_read_own_profile on public.cbt_admin_profiles for select to authenticated using(user_id=(select auth.uid()) and status='active');
drop policy if exists cbt_courses_admin_read on public.cbt_courses;
create policy cbt_courses_admin_read on public.cbt_courses for select to authenticated using(exists(select 1 from public.cbt_admin_profiles p where p.user_id=(select auth.uid()) and p.status='active'));
drop policy if exists cbt_candidates_admin_read on public.cbt_candidates;
create policy cbt_candidates_admin_read on public.cbt_candidates for select to authenticated using(exists(select 1 from public.cbt_admin_profiles p where p.user_id=(select auth.uid()) and p.status='active'));
drop policy if exists cbt_exams_admin_read on public.cbt_exams;
create policy cbt_exams_admin_read on public.cbt_exams for select to authenticated using(exists(select 1 from public.cbt_admin_profiles p where p.user_id=(select auth.uid()) and p.status='active'));
drop policy if exists cbt_assessments_admin_read on public.cbt_assessments;
create policy cbt_assessments_admin_read on public.cbt_assessments for select to authenticated using(exists(select 1 from public.cbt_admin_profiles p where p.user_id=(select auth.uid()) and p.status='active'));
drop policy if exists cbt_assessment_scores_admin_read on public.cbt_assessment_scores;
create policy cbt_assessment_scores_admin_read on public.cbt_assessment_scores for select to authenticated using(exists(select 1 from public.cbt_admin_profiles p where p.user_id=(select auth.uid()) and p.status='active'));
drop policy if exists cbt_academic_results_admin_read on public.cbt_academic_results;
create policy cbt_academic_results_admin_read on public.cbt_academic_results for select to authenticated using(exists(select 1 from public.cbt_admin_profiles p where p.user_id=(select auth.uid()) and p.status='active'));
drop policy if exists cbt_admission_letters_admin_read on public.cbt_admission_letters;
create policy cbt_admission_letters_admin_read on public.cbt_admission_letters for select to authenticated using(exists(select 1 from public.cbt_admin_profiles p where p.user_id=(select auth.uid()) and p.status='active'));
do $$ declare tbl regclass; begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') then
  foreach tbl in array array['public.cbt_admin_profiles'::regclass,'public.cbt_courses'::regclass,'public.cbt_candidates'::regclass,'public.cbt_exams'::regclass,'public.cbt_assessments'::regclass,'public.cbt_assessment_scores'::regclass,'public.cbt_academic_results'::regclass,'public.cbt_admission_letters'::regclass] loop
   if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=split_part(tbl::text,'.',2)) then execute format('alter publication supabase_realtime add table %s',tbl); end if;
  end loop;
 end if;
end; $$;
