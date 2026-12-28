create table if not exists public.cbt_admission_applications (
  id uuid primary key default gen_random_uuid(),
  application_no text not null unique,
  applicant_first_name text not null,
  applicant_middle_name text,
  applicant_last_name text not null,
  date_of_birth date,
  gender text,
  phone_number text not null,
  email text not null,
  state_of_origin text,
  lga text,
  address text,
  course_id uuid not null references public.cbt_courses(id),
  qualification text,
  examination_details jsonb not null default '[]'::jsonb,
  document_paths jsonb not null default '[]'::jsonb,
  status text not null default 'pending' check (status in ('pending','under_review','correction_requested','approved','rejected')),
  applicant_note text,
  review_note text,
  reviewed_by uuid,
  reviewed_at timestamptz,
  converted_student_id uuid,
  client_fingerprint text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists cbt_admission_applications_status_created_idx on public.cbt_admission_applications(status,created_at desc);
create index if not exists cbt_admission_applications_email_idx on public.cbt_admission_applications(email,application_no);
alter table public.cbt_admission_applications enable row level security;
revoke all on public.cbt_admission_applications from anon, authenticated;
grant all on public.cbt_admission_applications to service_role;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('admission-applications','admission-applications',false,3145728,array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do nothing;
