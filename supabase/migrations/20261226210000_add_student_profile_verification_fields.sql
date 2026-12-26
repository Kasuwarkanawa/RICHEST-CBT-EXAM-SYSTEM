-- Add verified demographic fields to the existing CBT candidate profile.
-- Nullable by design: legacy values are not inferred or fabricated.
alter table public.cbt_candidates
  add column if not exists date_of_birth date,
  add column if not exists gender text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.cbt_candidates'::regclass
      and conname='cbt_candidates_gender_check'
  ) then
    alter table public.cbt_candidates
      add constraint cbt_candidates_gender_check
      check (gender is null or gender in ('Male','Female','Other'));
  end if;
end $$;

comment on column public.cbt_candidates.date_of_birth is
  'Verified date of birth; nullable until checked against official student documents.';
comment on column public.cbt_candidates.gender is
  'Verified gender value; nullable until checked against official student documents.';
