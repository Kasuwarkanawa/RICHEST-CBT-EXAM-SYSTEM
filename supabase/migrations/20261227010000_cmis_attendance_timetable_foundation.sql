-- RICHEST CMIS Phase 3: Attendance and Teaching Timetable foundation.
-- Additive, empty tables only. No student, teacher, timetable or attendance rows are seeded.
begin;

create table public.cmis_venues (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  venue_type text not null default 'CLASSROOM'
    check (venue_type in ('CLASSROOM','LECTURE_HALL','LABORATORY','CLINICAL','OTHER')),
  capacity integer check (capacity is null or capacity > 0),
  location text,
  status text not null default 'ACTIVE' check (status in ('ACTIVE','INACTIVE')),
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (btrim(code) <> ''),
  check (btrim(name) <> '')
);

create table public.cmis_attendance_sessions (
  id uuid primary key default gen_random_uuid(),
  academic_session_id uuid not null references public.academic_sessions(id) on update cascade on delete restrict,
  course_id uuid not null references public.cbt_courses(id) on update cascade on delete restrict,
  level text not null check (level in ('100L','200L','300L')),
  semester text,
  roster_type text not null default 'CLASS' check (roster_type in ('CLASS','SUBJECT')),
  subject_id uuid references public.cbt_subjects(id) on update cascade on delete restrict,
  teacher_allocation_id uuid references public.cbt_subject_teacher_allocations(id) on update cascade on delete restrict,
  attendance_date date not null,
  starts_at time,
  ends_at time,
  status text not null default 'DRAFT'
    check (status in ('DRAFT','OPEN','SUBMITTED','APPROVED','LOCKED','CANCELLED')),
  notes text,
  created_by uuid not null,
  submitted_by uuid,
  submitted_at timestamptz,
  approved_by uuid,
  approved_at timestamptz,
  locked_by uuid,
  locked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((starts_at is null and ends_at is null) or (starts_at is not null and ends_at is not null and ends_at > starts_at)),
  check ((roster_type = 'CLASS' and subject_id is null and teacher_allocation_id is null)
      or (roster_type = 'SUBJECT' and subject_id is not null and teacher_allocation_id is not null))
);

create table public.cmis_attendance_records (
  id uuid primary key default gen_random_uuid(),
  attendance_session_id uuid not null references public.cmis_attendance_sessions(id) on update cascade on delete restrict,
  candidate_id uuid not null references public.cbt_candidates(id) on update cascade on delete restrict,
  attendance_status text not null check (attendance_status in ('PRESENT','ABSENT','LATE','EXCUSED')),
  marked_by uuid not null,
  marked_at timestamptz not null default now(),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (attendance_session_id,candidate_id)
);

create table public.cmis_attendance_corrections (
  id uuid primary key default gen_random_uuid(),
  attendance_record_id uuid not null references public.cmis_attendance_records(id) on update cascade on delete restrict,
  previous_status text not null check (previous_status in ('PRESENT','ABSENT','LATE','EXCUSED')),
  new_status text not null check (new_status in ('PRESENT','ABSENT','LATE','EXCUSED')),
  reason text not null check (length(btrim(reason)) >= 5),
  changed_by uuid not null,
  changed_at timestamptz not null default now()
);

create table public.cmis_timetable_entries (
  id uuid primary key default gen_random_uuid(),
  academic_session_id uuid not null references public.academic_sessions(id) on update cascade on delete restrict,
  course_id uuid not null references public.cbt_courses(id) on update cascade on delete restrict,
  level text not null check (level in ('100L','200L','300L')),
  semester text not null,
  subject_id uuid not null references public.cbt_subjects(id) on update cascade on delete restrict,
  teacher_allocation_id uuid not null references public.cbt_subject_teacher_allocations(id) on update cascade on delete restrict,
  venue_id uuid not null references public.cmis_venues(id) on update cascade on delete restrict,
  day_of_week smallint not null check (day_of_week between 1 and 7),
  starts_at time not null,
  ends_at time not null,
  effective_from date not null,
  effective_to date,
  status text not null default 'DRAFT' check (status in ('DRAFT','PUBLISHED','CANCELLED')),
  notes text,
  created_by uuid not null,
  published_by uuid,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  check (effective_to is null or effective_to >= effective_from)
);

create table public.cmis_timetable_change_log (
  id uuid primary key default gen_random_uuid(),
  timetable_entry_id uuid not null references public.cmis_timetable_entries(id) on update cascade on delete restrict,
  action text not null check (action in ('CREATED','UPDATED','PUBLISHED','CANCELLED')),
  reason text,
  before_data jsonb,
  after_data jsonb,
  changed_by uuid not null,
  changed_at timestamptz not null default now()
);

create index cmis_venues_status_name_idx on public.cmis_venues(status,name);
create index cmis_attendance_sessions_class_date_idx on public.cmis_attendance_sessions(academic_session_id,course_id,level,attendance_date);
create index cmis_attendance_sessions_subject_date_idx on public.cmis_attendance_sessions(subject_id,attendance_date) where subject_id is not null;
create index cmis_attendance_records_candidate_idx on public.cmis_attendance_records(candidate_id,attendance_session_id);
create index cmis_attendance_corrections_record_idx on public.cmis_attendance_corrections(attendance_record_id,changed_at desc);
create index cmis_timetable_entries_venue_day_idx on public.cmis_timetable_entries(venue_id,day_of_week,status);
create index cmis_timetable_entries_teacher_day_idx on public.cmis_timetable_entries(teacher_allocation_id,day_of_week,status);
create index cmis_timetable_entries_cohort_day_idx on public.cmis_timetable_entries(academic_session_id,course_id,level,day_of_week,status);
create index cmis_timetable_entries_dates_idx on public.cmis_timetable_entries(effective_from,effective_to);

create trigger cmis_venues_updated_at before update on public.cmis_venues for each row execute function public.set_updated_at();
create trigger cmis_attendance_sessions_updated_at before update on public.cmis_attendance_sessions for each row execute function public.set_updated_at();
create trigger cmis_attendance_records_updated_at before update on public.cmis_attendance_records for each row execute function public.set_updated_at();
create trigger cmis_timetable_entries_updated_at before update on public.cmis_timetable_entries for each row execute function public.set_updated_at();

alter table public.cmis_venues enable row level security;
alter table public.cmis_attendance_sessions enable row level security;
alter table public.cmis_attendance_records enable row level security;
alter table public.cmis_attendance_corrections enable row level security;
alter table public.cmis_timetable_entries enable row level security;
alter table public.cmis_timetable_change_log enable row level security;

revoke all on public.cmis_venues,public.cmis_attendance_sessions,public.cmis_attendance_records,
 public.cmis_attendance_corrections,public.cmis_timetable_entries,public.cmis_timetable_change_log
from public,anon,authenticated;
grant all on public.cmis_venues,public.cmis_attendance_sessions,public.cmis_attendance_records,
 public.cmis_attendance_corrections,public.cmis_timetable_entries,public.cmis_timetable_change_log
to service_role;

comment on table public.cmis_attendance_sessions is 'Class or subject attendance session; subject attendance requires a verified teacher allocation and approved roster workflow.';
comment on table public.cmis_attendance_records is 'Per-candidate attendance marks. Class roster population is server-side and scoped to course, level and academic session.';
comment on table public.cmis_attendance_corrections is 'Append-only attendance correction history with mandatory reason and actor.';
comment on table public.cmis_timetable_entries is 'Recurring weekly teaching timetable entries; publication requires active matching teacher allocation and server-side clash validation.';
comment on table public.cmis_timetable_change_log is 'Timetable change audit snapshots.';

commit;
