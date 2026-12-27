-- RICHEST CMIS Phase 9: student-facing institutional notices.
-- Additive notice board; no notices are seeded or published automatically.
begin;

create table public.cmis_student_notices (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 3 and 180),
  body text not null check (length(btrim(body)) between 3 and 10000),
  audience_course_id uuid references public.cbt_courses(id) on update cascade on delete restrict,
  audience_level text check (audience_level is null or audience_level in ('100L','200L','300L')),
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  status text not null default 'DRAFT' check (status in ('DRAFT','PUBLISHED','ARCHIVED')),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or ends_at > starts_at)
);

create index cmis_student_notices_live_idx
  on public.cmis_student_notices(status,starts_at desc,ends_at);
create index cmis_student_notices_audience_idx
  on public.cmis_student_notices(audience_course_id,audience_level,status);

create trigger cmis_student_notices_updated_at
  before update on public.cmis_student_notices
  for each row execute function public.set_updated_at();

alter table public.cmis_student_notices enable row level security;
revoke all on public.cmis_student_notices from public,anon,authenticated;
grant all on public.cmis_student_notices to service_role;

comment on table public.cmis_student_notices is
  'Institutional student notices. Staff management and student audience filtering are performed by the trusted Edge Function.';

commit;
