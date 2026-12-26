-- Manual roster identity review decisions. Additive only; existing roster rows remain unchanged.
alter table public.cbt_student_roster_drafts
  add column if not exists review_decision text,
  add column if not exists review_reason text,
  add column if not exists reviewed_by uuid references auth.users(id) on delete set null,
  add column if not exists reviewed_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.cbt_student_roster_drafts'::regclass
      and conname='cbt_student_roster_drafts_review_decision_check'
  ) then
    alter table public.cbt_student_roster_drafts
      add constraint cbt_student_roster_drafts_review_decision_check
      check (review_decision is null or review_decision in ('confirmed','rejected'));
  end if;
end $$;

create or replace function public.review_student_roster_draft(
  p_draft_id uuid,
  p_decision text,
  p_reason text,
  p_actor_id uuid,
  p_candidate_id uuid,
  p_candidate_snapshot jsonb
) returns public.cbt_student_roster_drafts
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_row public.cbt_student_roster_drafts;
begin
  if p_decision not in ('confirmed','rejected') then
    raise exception 'Invalid review decision';
  end if;
  if length(trim(coalesce(p_reason,''))) < 8 or length(trim(p_reason)) > 1000 then
    raise exception 'A review reason between 8 and 1000 characters is required';
  end if;
  if p_actor_id is null then raise exception 'Reviewer identity is required'; end if;
  if p_decision='confirmed' and (p_candidate_id is null or p_candidate_snapshot is null) then
    raise exception 'A verified candidate record is required to confirm a match';
  end if;

  update public.cbt_student_roster_drafts
  set review_decision=p_decision,
      review_reason=trim(p_reason),
      reviewed_by=p_actor_id,
      reviewed_at=now(),
      updated_at=now()
  where id=p_draft_id and status <> 'imported'
  returning * into v_row;

  if not found then raise exception 'Roster record not found or already imported'; end if;

  insert into public.cbt_audit_logs(actor_id,action,entity_type,entity_id,metadata)
  values (
    p_actor_id,
    case when p_decision='confirmed' then 'student_roster_match_confirmed' else 'student_roster_match_rejected' end,
    'student_roster_draft',
    p_draft_id,
    jsonb_build_object(
      'decision',p_decision,
      'reason',trim(p_reason),
      'candidateId',p_candidate_id,
      'candidateSnapshot',coalesce(p_candidate_snapshot,'null'::jsonb),
      'registrationNumber',v_row.reg_no,
      'courseId',v_row.course_id,
      'level',v_row.level
    )
  );
  return v_row;
end;
$$;

revoke all on function public.review_student_roster_draft(uuid,text,text,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.review_student_roster_draft(uuid,text,text,uuid,uuid,jsonb) to service_role;
