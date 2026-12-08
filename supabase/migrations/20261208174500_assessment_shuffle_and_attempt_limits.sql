alter table public.cbt_assessments
  add column if not exists shuffle_questions boolean not null default false,
  add column if not exists shuffle_options boolean not null default false,
  add column if not exists max_attempts integer not null default 1 check (max_attempts between 1 and 10);
alter table public.cbt_exams
  add column if not exists shuffle_questions boolean not null default false,
  add column if not exists shuffle_options boolean not null default false,
  add column if not exists max_attempts integer not null default 1 check (max_attempts between 1 and 10);