-- RICHEST CMIS Attendance workflow RPCs.
-- Functions are SECURITY INVOKER and executable only by the trusted service role.
begin;

create or replace function public.cmis_save_attendance_marks(
  p_session_id uuid,
  p_actor_id uuid,
  p_rows jsonb
) returns jsonb
language plpgsql
set search_path = public, pg_temp
as $attendance$
declare
  v_session public.cmis_attendance_sessions%rowtype;
  v_session_code text;
  v_course_name text;
  v_item record;
  v_candidate_id uuid;
  v_existing public.cmis_attendance_records%rowtype;
  v_saved integer := 0;
  v_corrected integer := 0;
begin
  if p_actor_id is null or jsonb_typeof(p_rows) <> 'array'
     or jsonb_array_length(p_rows) < 1 or jsonb_array_length(p_rows) > 500 then
    raise exception using errcode='22023', message='Submit between 1 and 500 attendance marks.';
  end if;

  if exists (
    select 1 from jsonb_to_recordset(p_rows) as x(candidate_id uuid, attendance_status text, reason text)
    group by candidate_id having count(*) > 1
  ) then
    raise exception using errcode='22023', message='A student appears more than once in this attendance submission.';
  end if;

  select s.*, a.code, c.name
    into v_session, v_session_code, v_course_name
  from public.cmis_attendance_sessions s
  join public.academic_sessions a on a.id=s.academic_session_id
  join public.cbt_courses c on c.id=s.course_id
  where s.id=p_session_id
  for update of s;

  if not found then raise exception using errcode='P0002', message='Attendance session not found.'; end if;
  if v_session.status <> 'OPEN' then
    raise exception using errcode='22023', message='Only an OPEN attendance session can be marked.';
  end if;
  if v_session.roster_type <> 'CLASS' then
    raise exception using errcode='22023', message='Subject attendance requires verified subject enrolment and is not enabled yet.';
  end if;

  for v_item in
    select * from jsonb_to_recordset(p_rows)
      as x(candidate_id uuid, attendance_status text, reason text)
  loop
    v_candidate_id := v_item.candidate_id;
    if v_candidate_id is null or v_item.attendance_status not in ('PRESENT','ABSENT','LATE','EXCUSED') then
      raise exception using errcode='22023', message='Each mark needs a valid student and attendance status.';
    end if;

    if not exists (
      select 1 from public.cbt_candidates c
      where c.id=v_candidate_id and c.is_active=true
        and c.course_of_study=v_course_name
        and c.level=v_session.level
        and c.session=v_session_code
    ) then
      raise exception using errcode='22023', message='A selected student is not an active member of this class roster.';
    end if;

    select * into v_existing
    from public.cmis_attendance_records
    where attendance_session_id=p_session_id and candidate_id=v_candidate_id
    for update;

    if found then
      if v_existing.attendance_status <> v_item.attendance_status then
        if length(btrim(coalesce(v_item.reason,''))) < 5 then
          raise exception using errcode='22023', message='A correction reason of at least five characters is required when changing an existing mark.';
        end if;
        insert into public.cmis_attendance_corrections(
          attendance_record_id,previous_status,new_status,reason,changed_by
        ) values (
          v_existing.id,v_existing.attendance_status,v_item.attendance_status,
          left(btrim(v_item.reason),1000),p_actor_id
        );
        update public.cmis_attendance_records
        set attendance_status=v_item.attendance_status,marked_by=p_actor_id,marked_at=now()
        where id=v_existing.id;
        v_corrected := v_corrected + 1;
      end if;
    else
      insert into public.cmis_attendance_records(
        attendance_session_id,candidate_id,attendance_status,marked_by
      ) values (
        p_session_id,v_candidate_id,v_item.attendance_status,p_actor_id
      );
      v_saved := v_saved + 1;
    end if;
  end loop;

  return jsonb_build_object('saved',v_saved,'corrected',v_corrected);
end;
$attendance$;

create or replace function public.cmis_submit_attendance_session(
  p_session_id uuid,
  p_actor_id uuid
) returns jsonb
language plpgsql
set search_path = public, pg_temp
as $submit$
declare
  v_session public.cmis_attendance_sessions%rowtype;
  v_session_code text;
  v_course_name text;
  v_roster_count integer;
  v_mark_count integer;
begin
  select s.*, a.code, c.name
    into v_session, v_session_code, v_course_name
  from public.cmis_attendance_sessions s
  join public.academic_sessions a on a.id=s.academic_session_id
  join public.cbt_courses c on c.id=s.course_id
  where s.id=p_session_id
  for update of s;

  if not found then raise exception using errcode='P0002', message='Attendance session not found.'; end if;
  if v_session.status <> 'OPEN' then raise exception using errcode='22023', message='Only an OPEN attendance session can be submitted.'; end if;
  if v_session.roster_type <> 'CLASS' then raise exception using errcode='22023', message='Subject attendance is not enabled until verified enrolment is available.'; end if;

  select count(*) into v_roster_count from public.cbt_candidates c
  where c.is_active=true and c.course_of_study=v_course_name
    and c.level=v_session.level and c.session=v_session_code;

  select count(*) into v_mark_count from public.cmis_attendance_records r
  join public.cbt_candidates c on c.id=r.candidate_id
  where r.attendance_session_id=p_session_id and c.is_active=true
    and c.course_of_study=v_course_name and c.level=v_session.level and c.session=v_session_code;

  if v_roster_count=0 or v_mark_count<>v_roster_count then
    raise exception using errcode='22023', message='Every active student on the class roster must have a mark before submission.';
  end if;

  update public.cmis_attendance_sessions
  set status='SUBMITTED',submitted_by=p_actor_id,submitted_at=now()
  where id=p_session_id;

  return jsonb_build_object('session_id',p_session_id,'status','SUBMITTED','roster_count',v_roster_count);
end;
$submit$;

revoke all on function public.cmis_save_attendance_marks(uuid,uuid,jsonb) from public,anon,authenticated;
revoke all on function public.cmis_submit_attendance_session(uuid,uuid) from public,anon,authenticated;
grant execute on function public.cmis_save_attendance_marks(uuid,uuid,jsonb) to service_role;
grant execute on function public.cmis_submit_attendance_session(uuid,uuid) to service_role;

commit;
