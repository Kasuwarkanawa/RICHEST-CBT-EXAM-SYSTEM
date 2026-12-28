-- Link an approved online admission application to its pending student registration record.
-- No student account or PIN is created by this link.
alter table public.cbt_admission_applications
  add column if not exists student_registration_id uuid
  references public.cbt_student_registrations(id) on delete set null;

create unique index if not exists cbt_admission_applications_student_registration_uidx
  on public.cbt_admission_applications(student_registration_id)
  where student_registration_id is not null;
