alter table public.cbt_result_checker_pins
  add column if not exists student_id uuid references public.cbt_candidates(id) on delete cascade;

do $$
begin
  if exists (select 1 from public.cbt_result_checker_pins where student_id is null) then
    raise exception 'Cannot enforce student-specific result PINs while unassigned PIN rows exist.';
  end if;
end $$;

alter table public.cbt_result_checker_pins
  alter column student_id set not null;

create index if not exists cbt_result_checker_pins_student_scope_idx
  on public.cbt_result_checker_pins(student_id, is_active, expires_at);