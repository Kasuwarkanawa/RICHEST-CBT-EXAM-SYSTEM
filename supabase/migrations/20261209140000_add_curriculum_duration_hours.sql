-- Store official curriculum duration and declared semester totals.
alter table public.cbt_subjects
  add column if not exists duration_hours integer;

alter table public.cbt_subjects
  drop constraint if exists cbt_subjects_duration_hours_check;
alter table public.cbt_subjects
  add constraint cbt_subjects_duration_hours_check
  check (duration_hours is null or duration_hours between 1 and 500);

create table if not exists public.cbt_curriculum_semester_totals (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.cbt_courses(id) on delete cascade,
  level text not null check (level in ('100L','200L','300L')),
  academic_session text not null default 'All Sessions',
  semester text not null check (semester in ('First Semester','Second Semester')),
  declared_total_hours integer not null check (declared_total_hours > 0),
  declared_total_units numeric(5,2) not null check (declared_total_units > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(course_id,level,academic_session,semester)
);

alter table public.cbt_curriculum_semester_totals enable row level security;
drop policy if exists "Admins manage curriculum semester totals" on public.cbt_curriculum_semester_totals;
create policy "Admins manage curriculum semester totals"
on public.cbt_curriculum_semester_totals
for all to authenticated
using (exists (
  select 1 from public.cbt_admin_profiles p
  where p.user_id = auth.uid() and p.status = 'active'
))
with check (exists (
  select 1 from public.cbt_admin_profiles p
  where p.user_id = auth.uid() and p.status = 'active'
));

-- CHEW 100L, First Year Second Semester (official course durations supplied by the school).
update public.cbt_subjects s
set duration_hours = v.hours, updated_at = now()
from public.cbt_courses c,
(values
 ('CHE 102',30),('CHE 104',30),('CHE 106',30),('CHE 108',45),
 ('CHE 110',45),('CHE 112',30),('CHE 114',30),('CHE 116',90),
 ('CHE 118',15),('GNS 102',30),('STB 102',45)
) as v(code,hours)
where s.course_id=c.id and c.code='CHEW' and s.subject_code=v.code
  and s.level='100L' and s.semester='Second Semester' and s.academic_session='All Sessions';

-- CHEW 300L, Third Year First Semester.
update public.cbt_subjects s
set duration_hours = v.hours, updated_at = now()
from public.cbt_courses c,
(values
 ('CHE 301',15),('CHE 303',30),('CHE 305',30),('CHE 307',30),
 ('CHE 309',15),('CHE 311',30),('CHE 313',45),('CHE 315',30),('CHE 317',120)
) as v(code,hours)
where s.course_id=c.id and c.code='CHEW' and s.subject_code=v.code
  and s.level='300L' and s.semester='First Semester' and s.academic_session='All Sessions';

-- CHEW 300L, Third Year Second Semester.
update public.cbt_subjects s
set duration_hours = v.hours, updated_at = now()
from public.cbt_courses c,
(values
 ('CHE 302',30),('CHE 304',30),('CHE 306',15),('CHE 308',30),
 ('BUS 310',30),('CHE 312',90)
) as v(code,hours)
where s.course_id=c.id and c.code='CHEW' and s.subject_code=v.code
  and s.level='300L' and s.semester='Second Semester' and s.academic_session='All Sessions';

insert into public.cbt_curriculum_semester_totals
(course_id,level,academic_session,semester,declared_total_hours,declared_total_units)
select c.id,v.level,'All Sessions',v.semester,v.hours,v.units
from public.cbt_courses c
cross join (values
 ('100L','Second Semester',420,24),
 ('300L','First Semester',360,23),
 ('300L','Second Semester',235,13)
) as v(level,semester,hours,units)
where c.code='CHEW'
on conflict(course_id,level,academic_session,semester)
do update set declared_total_hours=excluded.declared_total_hours,
              declared_total_units=excluded.declared_total_units,
              updated_at=now();
