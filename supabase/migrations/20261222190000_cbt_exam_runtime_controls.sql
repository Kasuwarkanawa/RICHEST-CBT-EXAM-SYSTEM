alter table public.cbt_exams
  add column if not exists malpractice_guards jsonb not null default '["tab_hidden","window_blur","fullscreen_exit","copy_attempt","paste_attempt","context_menu","developer_tools_shortcut"]'::jsonb,
  add column if not exists malpractice_notifications boolean not null default true,
  add column if not exists auto_submission boolean not null default true,
  add column if not exists auto_logout boolean not null default true;

update public.cbt_exams
set malpractice_guards = case when malpractice_guards is null or malpractice_guards = '[]'::jsonb then '["tab_hidden","window_blur","fullscreen_exit","copy_attempt","paste_attempt","context_menu","developer_tools_shortcut"]'::jsonb else malpractice_guards end,
    malpractice_notifications = coalesce(malpractice_notifications, true),
    auto_submission = coalesce(auto_submission, true),
    auto_logout = coalesce(auto_logout, true);
