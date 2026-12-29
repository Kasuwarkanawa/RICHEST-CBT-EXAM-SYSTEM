-- Department / course / level scoped timetable file distribution.
create table if not exists public.cmis_timetable_uploads (
  id uuid primary key default gen_random_uuid(),
  department text not null,
  course_id uuid not null references public.cbt_courses(id) on delete restrict,
  levels text[] not null check (cardinality(levels) > 0),
  academic_session_id uuid not null references public.academic_sessions(id) on delete restrict,
  storage_path text not null unique,
  original_filename text not null,
  content_type text not null,
  file_size bigint not null check (file_size > 0 and file_size <= 20971520),
  status text not null default 'PENDING' check (status in ('PENDING','APPROVED','REJECTED','ISSUED')),
  uploaded_by uuid not null references auth.users(id),
  uploaded_at timestamptz not null default now(),
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  issued_by uuid references auth.users(id),
  issued_at timestamptz,
  review_note text,
  updated_at timestamptz not null default now()
);
create index if not exists cmis_timetable_uploads_audience_idx
  on public.cmis_timetable_uploads (department, course_id, status, academic_session_id);
create index if not exists cmis_timetable_uploads_levels_idx
  on public.cmis_timetable_uploads using gin (levels);
alter table public.cmis_timetable_uploads enable row level security;
revoke all on table public.cmis_timetable_uploads from anon, authenticated;
grant all on table public.cmis_timetable_uploads to service_role;

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values (
  'cmis-timetables',
  'cmis-timetables',
  false,
  20971520,
  array[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/csv',
    'image/png',
    'image/jpeg'
  ]
)
on conflict (id) do update set
  public=false,
  file_size_limit=excluded.file_size_limit,
  allowed_mime_types=excluded.allowed_mime_types;
