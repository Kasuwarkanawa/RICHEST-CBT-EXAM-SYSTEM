-- RICHEST CMIS Phase 2A: additive Faculty and Academic Session registry.
-- Existing departments/programs/semesters remain the authoritative normalized tables.
-- No backfill or student/CBT data mutation is performed by this migration.

create table public.faculties (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  short_name text not null default '',
  status text not null default 'ACTIVE'
    check (status in ('ACTIVE', 'INACTIVE')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint faculties_code_not_blank check (btrim(code) <> ''),
  constraint faculties_name_not_blank check (btrim(name) <> '')
);

create table public.academic_sessions (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  label text not null,
  start_date date null,
  end_date date null,
  status text not null default 'PLANNED'
    check (status in ('PLANNED', 'ACTIVE', 'CLOSED')),
  is_current boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint academic_sessions_code_not_blank check (btrim(code) <> ''),
  constraint academic_sessions_label_not_blank check (btrim(label) <> ''),
  constraint academic_sessions_date_order check (
    start_date is null or end_date is null or start_date <= end_date
  ),
  constraint academic_sessions_current_must_be_active check (
    not is_current or status = 'ACTIVE'
  )
);

-- At most one academic session can be marked current.
create unique index academic_sessions_one_current_idx
  on public.academic_sessions (is_current)
  where is_current = true;

-- Department-to-faculty assignment is nullable during the controlled rollout.
-- No existing department is assigned to a guessed faculty.
alter table public.departments
  add column faculty_id uuid null
  references public.faculties(id) on update cascade on delete restrict;

create index departments_faculty_id_idx
  on public.departments (faculty_id)
  where faculty_id is not null;

create trigger set_faculties_updated_at
  before update on public.faculties
  for each row execute function public.set_updated_at();

create trigger set_academic_sessions_updated_at
  before update on public.academic_sessions
  for each row execute function public.set_updated_at();

alter table public.faculties enable row level security;
alter table public.academic_sessions enable row level security;

-- Keep the production service-role-only access pattern. All application
-- access must pass through authenticated server-side Edge Function checks.
revoke all on table public.faculties from public, anon, authenticated;
revoke all on table public.academic_sessions from public, anon, authenticated;
grant all on table public.faculties to service_role;
grant all on table public.academic_sessions to service_role;

comment on table public.faculties is
  'RICHEST institutional faculty master; maintained through Super Admin server routes.';
comment on table public.academic_sessions is
  'RICHEST academic year/session master; distinct from student intake batches.';
comment on column public.departments.faculty_id is
  'Nullable faculty association; populate only from College-approved department mappings.';
