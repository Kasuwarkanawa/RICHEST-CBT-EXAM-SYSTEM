-- Private registry for the four independently replaceable CPanel default samples.
create table if not exists public.cbt_admin_samples (
  category text primary key check (category in ('timetable','admission-letter','statement-of-results','students-results')),
  storage_path text not null unique,
  original_filename text not null,
  content_type text not null,
  file_size bigint not null check (file_size > 0 and file_size <= 20971520),
  uploaded_by uuid not null references auth.users(id),
  uploaded_at timestamptz not null default now()
);
alter table public.cbt_admin_samples enable row level security;
revoke all on table public.cbt_admin_samples from anon, authenticated;
grant all on table public.cbt_admin_samples to service_role;

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values (
  'cpanel-samples',
  'cpanel-samples',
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
