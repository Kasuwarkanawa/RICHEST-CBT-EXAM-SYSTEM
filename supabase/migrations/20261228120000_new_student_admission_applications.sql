create table if not exists public.cbt_admission_applications (
 id uuid primary key default gen_random_uuid(), application_reference text not null unique, client_fingerprint text not null,
 first_name text not null, middle_name text not null default '', last_name text not null,
 date_of_birth date not null, gender text not null, phone_number text not null, email text not null,
 residential_address text not null, guardian_name text not null, guardian_phone text not null,
 course_id uuid not null references public.cbt_courses(id), entry_level text not null, academic_session text not null default '', admission_intake text not null,
 qualification text not null, examination_type text not null, examination_number text not null, examination_year integer not null,
 passport_path text not null, result_path text not null,
 status text not null default 'submitted' check (status in ('submitted','under_review','accepted','rejected')),
 review_note text not null default '', reviewed_by uuid, reviewed_at timestamptz,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists cbt_admission_applications_status_created_idx on public.cbt_admission_applications(status,created_at desc);
create index if not exists cbt_admission_applications_fingerprint_created_idx on public.cbt_admission_applications(client_fingerprint,created_at desc);
create index if not exists cbt_admission_applications_email_idx on public.cbt_admission_applications(lower(email));
alter table public.cbt_admission_applications enable row level security;
revoke all on public.cbt_admission_applications from anon, authenticated;
grant all on public.cbt_admission_applications to service_role;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('cbt-admission-documents','cbt-admission-documents',false,2097152,array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do update set public=false,file_size_limit=3145728,allowed_mime_types=excluded.allowed_mime_types;
