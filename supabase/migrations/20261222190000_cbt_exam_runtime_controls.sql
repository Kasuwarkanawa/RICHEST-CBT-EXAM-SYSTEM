alter table public.cbt_exams
  add column if not exists malpractice_guards jsonb not null default '[]'::jsonb,
  add column if not exists malpractice_notifications boolean not null default true,
  add column if not exists auto_submission boolean not null default true,
  add column if not exists auto_logout boolean not null default true;

update public.cbt_exams
set malpractice_guards = coalesce(malpractice_guards, '[]'::jsonb),
    malpractice_notifications = coalesce(malpractice_notifications, true),
    auto_submission = coalesce(auto_submission, true),
    auto_logout = coalesce(auto_logout, true);
