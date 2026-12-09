create table if not exists public.cbt_student_roster_drafts (
  id uuid primary key default gen_random_uuid(),
  source_batch text not null default 'RIGCHEST Level 100 CHEW roster',
  source_serial integer not null,
  full_name text not null,
  reg_no text not null,
  address text not null default '',
  course_id uuid not null references public.cbt_courses(id),
  level text not null check (level in ('100L','200L','300L')),
  status text not null default 'draft' check (status in ('draft','ready','imported','needs_review')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (source_batch, source_serial)
);
create index if not exists cbt_student_roster_drafts_course_level_idx
  on public.cbt_student_roster_drafts(course_id,level);
create index if not exists cbt_student_roster_drafts_reg_no_idx
  on public.cbt_student_roster_drafts(reg_no);
alter table public.cbt_student_roster_drafts enable row level security;
revoke all on public.cbt_student_roster_drafts from anon, authenticated;
grant all on public.cbt_student_roster_drafts to service_role;
