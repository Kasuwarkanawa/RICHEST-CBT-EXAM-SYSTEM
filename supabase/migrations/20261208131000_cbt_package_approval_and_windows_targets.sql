alter table public.cbt_assessments
  add column if not exists cbt_questions jsonb not null default '[]'::jsonb,
  add column if not exists cbt_package_status text not null default 'not_requested',
  add column if not exists cbt_approved_by uuid references auth.users(id) on delete set null,
  add column if not exists cbt_approved_at timestamptz;

create table if not exists public.cbt_packages (
  id uuid primary key default gen_random_uuid(),
  assessment_id uuid not null references public.cbt_assessments(id) on delete restrict,
  windows_versions text[] not null,
  mode text not null check (mode in ('online','offline','both')),
  status text not null default 'generated' check (status in ('generated','revoked')),
  package_payload jsonb not null,
  created_by uuid references auth.users(id) on delete set null,
  approved_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists cbt_packages_assessment_created_idx on public.cbt_packages(assessment_id,created_at desc);
alter table public.cbt_packages enable row level security;
revoke all on public.cbt_packages from anon, authenticated;
revoke all on public.cbt_assessments from anon, authenticated;
grant select on public.cbt_assessments to authenticated;
