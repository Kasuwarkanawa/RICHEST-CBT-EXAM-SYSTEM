-- Student portal 4-digit PIN lifecycle and lockout.
alter table public.cbt_candidates
  add column if not exists pin_reset_required boolean not null default true,
  add column if not exists pin_failed_attempts integer not null default 0 check (pin_failed_attempts >= 0),
  add column if not exists pin_locked_until timestamptz;
