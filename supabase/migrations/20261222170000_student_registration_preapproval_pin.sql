alter table public.cbt_student_registrations
  add column if not exists pin_hash text,
  add column if not exists pin_salt text;

alter table public.cbt_student_registrations
  add constraint cbt_student_registrations_pin_pair_check
  check ((pin_hash is null and pin_salt is null) or (pin_hash is not null and pin_salt is not null));
