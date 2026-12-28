-- Controlled rescheduling for already-published weekly timetable entries.
-- The current published entry remains active until its successor is published.
begin;

alter table public.cmis_timetable_entries
  add column if not exists supersedes_entry_id uuid
  references public.cmis_timetable_entries(id) on delete restrict;

create index if not exists cmis_timetable_entries_supersedes_idx
  on public.cmis_timetable_entries(supersedes_entry_id)
  where supersedes_entry_id is not null;

alter table public.cmis_timetable_change_log
  drop constraint if exists cmis_timetable_change_log_action_check;
alter table public.cmis_timetable_change_log
  add constraint cmis_timetable_change_log_action_check
  check (action = any (array[
    'CREATED','UPDATED','PUBLISHED','CANCELLED','RESCHEDULE_DRAFT','SUPERSEDED'
  ]::text[]));

create or replace function public.cmis_reschedule_timetable_entry(
  p_old_entry_id uuid,
  p_actor_id uuid,
  p_data jsonb
) returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_old public.cmis_timetable_entries;
  v_session_id uuid := nullif(p_data->>'academicSessionId','')::uuid;
  v_course_id uuid := nullif(p_data->>'courseId','')::uuid;
  v_subject_id uuid := nullif(p_data->>'subjectId','')::uuid;
  v_allocation_id uuid := nullif(p_data->>'teacherAllocationId','')::uuid;
  v_venue_id uuid := nullif(p_data->>'venueId','')::uuid;
  v_level text := p_data->>'level';
  v_semester text := p_data->>'semester';
  v_day integer := nullif(p_data->>'dayOfWeek','')::integer;
  v_start time := nullif(p_data->>'startsAt','')::time;
  v_end time := nullif(p_data->>'endsAt','')::time;
  v_from date := nullif(p_data->>'effectiveFrom','')::date;
  v_to date := nullif(p_data->>'effectiveTo','')::date;
  v_session_code text;
  v_teacher uuid;
  v_entry public.cmis_timetable_entries;
  v_conflict text;
begin
  if p_actor_id is null or p_old_entry_id is null then
    raise exception 'A published timetable entry and authorised actor are required.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('richest-cmis-weekly-timetable',0));

  select * into v_old from public.cmis_timetable_entries
    where id=p_old_entry_id for update;
  if not found or v_old.status<>'PUBLISHED' then
    raise exception 'Only a published timetable entry can be rescheduled.';
  end if;
  if exists(select 1 from public.cmis_timetable_entries
    where supersedes_entry_id=p_old_entry_id and status<>'CANCELLED') then
    raise exception 'A replacement draft already exists for this timetable entry. Publish or cancel it first.';
  end if;

  if v_session_id is distinct from v_old.academic_session_id
    or v_course_id is distinct from v_old.course_id
    or v_level is distinct from v_old.level
    or v_semester is distinct from v_old.semester
    or v_subject_id is distinct from v_old.subject_id then
    raise exception 'A reschedule must keep the same session, programme, level, semester and subject. Use a new timetable entry for a different class.';
  end if;
  if v_allocation_id is null or v_venue_id is null or v_day is null
    or v_day not between 1 and 7 or v_start is null or v_end is null
    or v_end<=v_start or v_from is null or v_from<=v_old.effective_from
    or (v_old.effective_to is not null and v_from>v_old.effective_to)
    or (v_to is not null and v_to<v_from)
    or (v_old.effective_to is not null and v_to is not null and v_to>v_old.effective_to) then
    raise exception 'Enter valid replacement times and dates. The new effective date must fall after the current timetable start and within its existing date range.';
  end if;

  select code into v_session_code from public.academic_sessions
    where id=v_session_id and status='ACTIVE';
  if v_session_code is null then raise exception 'Select an active academic session.'; end if;

  select teacher_user_id into v_teacher from public.cbt_subject_teacher_allocations
    where id=v_allocation_id and is_active=true and course_id=v_course_id
      and subject_id=v_subject_id and level=v_level
      and academic_session in (v_session_code,'All Sessions') and semester=v_semester;
  if v_teacher is null then raise exception 'The selected lecturer allocation is not active or does not match this class, subject, semester and session.'; end if;
  if not exists(select 1 from public.cmis_venues where id=v_venue_id and status='ACTIVE') then
    raise exception 'Select an active venue.';
  end if;

  select case
    when t.venue_id=v_venue_id then 'Venue clash: this venue is already booked.'
    when a.teacher_user_id=v_teacher then 'Lecturer clash: this lecturer already has a class.'
    when t.course_id=v_course_id and t.level=v_level then 'Class clash: this cohort already has a class.'
  end into v_conflict
  from public.cmis_timetable_entries t
  join public.cbt_subject_teacher_allocations a on a.id=t.teacher_allocation_id
  where t.status<>'CANCELLED'
    and t.academic_session_id=v_session_id
    and t.day_of_week=v_day
    and t.id<>v_old.id
    and daterange(t.effective_from,coalesce(t.effective_to,'infinity'::date),'[]')
      && daterange(v_from,coalesce(v_to,'infinity'::date),'[]')
    and v_start<t.ends_at and v_end>t.starts_at
    and (t.venue_id=v_venue_id or a.teacher_user_id=v_teacher
      or (t.course_id=v_course_id and t.level=v_level))
  limit 1;
  if v_conflict is not null then raise exception '%',v_conflict; end if;

  insert into public.cmis_timetable_entries(
    academic_session_id,course_id,level,semester,subject_id,teacher_allocation_id,
    venue_id,day_of_week,starts_at,ends_at,effective_from,effective_to,notes,
    status,created_by,supersedes_entry_id
  ) values (
    v_session_id,v_course_id,v_level,v_semester,v_subject_id,v_allocation_id,
    v_venue_id,v_day,v_start,v_end,v_from,v_to,
    nullif(btrim(p_data->>'notes'),''),
    'DRAFT',p_actor_id,v_old.id
  ) returning * into v_entry;

  insert into public.cmis_timetable_change_log(
    timetable_entry_id,action,reason,before_data,after_data,changed_by
  ) values (
    v_entry.id,'RESCHEDULE_DRAFT','Replacement draft for published timetable entry '||v_old.id,
    to_jsonb(v_old),to_jsonb(v_entry),p_actor_id
  );
  return to_jsonb(v_entry);
end;
$$;

create or replace function public.cmis_publish_timetable_entry(
  p_entry_id uuid,
  p_actor_id uuid
) returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_entry public.cmis_timetable_entries;
  v_before jsonb;
  v_session_code text;
  v_teacher uuid;
  v_old public.cmis_timetable_entries;
  v_old_before jsonb;
begin
  if p_actor_id is null then raise exception 'Invalid publishing actor.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('richest-cmis-weekly-timetable',0));
  select * into v_entry from public.cmis_timetable_entries where id=p_entry_id for update;
  if not found then raise exception 'Timetable entry not found.'; end if;
  if v_entry.status='PUBLISHED' then return to_jsonb(v_entry); end if;
  if v_entry.status<>'DRAFT' then raise exception 'Only draft timetable entries can be published.'; end if;

  select code into v_session_code from public.academic_sessions
    where id=v_entry.academic_session_id and status='ACTIVE';
  if v_session_code is null then raise exception 'The academic session is no longer active.'; end if;
  select teacher_user_id into v_teacher from public.cbt_subject_teacher_allocations
    where id=v_entry.teacher_allocation_id and is_active=true and course_id=v_entry.course_id
      and subject_id=v_entry.subject_id and level=v_entry.level
      and academic_session in (v_session_code,'All Sessions') and semester=v_entry.semester;
  if v_teacher is null then raise exception 'The lecturer allocation is no longer active or valid.'; end if;
  if not exists(select 1 from public.cmis_venues where id=v_entry.venue_id and status='ACTIVE') then
    raise exception 'The venue is no longer active.'; end if;

  if v_entry.supersedes_entry_id is not null then
    select * into v_old from public.cmis_timetable_entries
      where id=v_entry.supersedes_entry_id for update;
    if not found or v_old.status<>'PUBLISHED'
      or v_entry.effective_from<=v_old.effective_from
      or (v_old.effective_to is not null and v_entry.effective_from>v_old.effective_to) then
      raise exception 'The original published timetable has changed. Refresh and create a new reschedule draft.';
    end if;
  end if;

  if exists(
    select 1 from public.cmis_timetable_entries t
    join public.cbt_subject_teacher_allocations a on a.id=t.teacher_allocation_id
    where t.id<>v_entry.id
      and (v_entry.supersedes_entry_id is null or t.id<>v_entry.supersedes_entry_id)
      and t.status='PUBLISHED'
      and t.academic_session_id=v_entry.academic_session_id
      and t.day_of_week=v_entry.day_of_week
      and daterange(t.effective_from,coalesce(t.effective_to,'infinity'::date),'[]')
        && daterange(v_entry.effective_from,coalesce(v_entry.effective_to,'infinity'::date),'[]')
      and v_entry.starts_at<t.ends_at and v_entry.ends_at>t.starts_at
      and (t.venue_id=v_entry.venue_id or a.teacher_user_id=v_teacher
        or (t.course_id=v_entry.course_id and t.level=v_entry.level))
  ) then raise exception 'A lecturer, venue or class clash exists. Resolve it before publishing.'; end if;

  if v_entry.supersedes_entry_id is not null then
    v_old_before:=to_jsonb(v_old);
    update public.cmis_timetable_entries
      set effective_to=v_entry.effective_from-1,updated_at=now()
      where id=v_old.id;
    select * into v_old from public.cmis_timetable_entries where id=v_old.id;
    insert into public.cmis_timetable_change_log(
      timetable_entry_id,action,reason,before_data,after_data,changed_by
    ) values (
      v_old.id,'SUPERSEDED','Replaced by published timetable entry '||v_entry.id,
      v_old_before,to_jsonb(v_old),p_actor_id
    );
  end if;

  v_before:=to_jsonb(v_entry);
  update public.cmis_timetable_entries
    set status='PUBLISHED',published_by=p_actor_id,published_at=now(),updated_at=now()
    where id=p_entry_id returning * into v_entry;
  insert into public.cmis_timetable_change_log(timetable_entry_id,action,before_data,after_data,changed_by)
    values(v_entry.id,'PUBLISHED',v_before,to_jsonb(v_entry),p_actor_id);
  return to_jsonb(v_entry);
end;
$$;

revoke all on function public.cmis_reschedule_timetable_entry(uuid,uuid,jsonb) from public,anon,authenticated;
revoke all on function public.cmis_publish_timetable_entry(uuid,uuid) from public,anon,authenticated;
grant execute on function public.cmis_reschedule_timetable_entry(uuid,uuid,jsonb) to service_role;
grant execute on function public.cmis_publish_timetable_entry(uuid,uuid) to service_role;

commit;
