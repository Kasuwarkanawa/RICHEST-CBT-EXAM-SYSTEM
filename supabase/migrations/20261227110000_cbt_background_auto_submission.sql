-- RICHEST CBT: server-side timeout finalization.
-- Runs independently of the student's browser so expired active attempts are finalized
-- even if the student closes the application or the computer loses power.
begin;

create extension if not exists pg_cron with schema pg_catalog;

grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;

create or replace function public.finalize_expired_cbt_attempts()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $finalize$
declare
  v_count integer := 0;
begin
  with due as materialized (
    select
      a.id,
      a.candidate_id,
      a.exam_id,
      a.reg_no,
      coalesce(a.answers,'[]'::jsonb) as answers,
      case
        when jsonb_typeof(a.exam_snapshot->'questions') = 'array'
          then a.exam_snapshot->'questions'
        else '[]'::jsonb
      end as questions,
      a.exam_snapshot->>'auto_submission' as auto_submission
    from public.cbt_attempts a
    where a.status = 'active'
      and a.ends_at <= now()
    order by a.ends_at
    limit 200
    for update skip locked
  ),
  scored as (
    select
      d.*,
      jsonb_array_length(d.questions) as question_total,
      (
        select count(*)::numeric
        from jsonb_array_elements(d.questions) with ordinality q(value, ordinal)
        where d.answers->((q.ordinal - 1)::integer) = q.value->'answer'
      ) as calculated_score
    from due d
  ),
  finalized as (
    update public.cbt_attempts a
    set
      status = case when s.auto_submission = 'false' then 'expired' else 'submitted' end,
      submitted_at = case when s.auto_submission = 'false' then null else now() end,
      score = case when s.auto_submission = 'false' then null else s.calculated_score end,
      total = case when s.auto_submission = 'false' then null else s.question_total end,
      percentage = case
        when s.auto_submission = 'false' or s.question_total = 0 then 0
        else round((s.calculated_score / s.question_total::numeric) * 100, 2)
      end,
      updated_at = now()
    from scored s
    where a.id = s.id
      and a.status = 'active'
    returning a.*
  ),
  saved_results as (
    insert into public.cbt_results
      (attempt_id,candidate_id,exam_id,reg_no,score,total,percentage,source,submitted_at)
    select
      f.id,f.candidate_id,f.exam_id,f.reg_no,
      coalesce(f.score,0),coalesce(f.total,0),coalesce(f.percentage,0),
      'online',f.submitted_at
    from finalized f
    where f.status = 'submitted'
    on conflict (attempt_id) do update set
      candidate_id = excluded.candidate_id,
      exam_id = excluded.exam_id,
      reg_no = excluded.reg_no,
      score = excluded.score,
      total = excluded.total,
      percentage = excluded.percentage,
      source = excluded.source,
      submitted_at = excluded.submitted_at
    returning attempt_id
  ),
  audit_events as (
    insert into public.cbt_audit_logs(action,entity_type,entity_id,metadata)
    select
      case when f.status = 'submitted' then 'student_attempt_auto_submitted' else 'student_attempt_expired' end,
      'attempt',
      f.id::text,
      jsonb_build_object(
        'regNo',f.reg_no,
        'score',case when f.status = 'submitted' then f.score else null end,
        'total',case when f.status = 'submitted' then f.total else null end,
        'source','server_scheduler'
      )
    from finalized f
    returning id
  )
  select count(*)::integer into v_count from finalized;

  return v_count;
end;
$finalize$;

revoke all on function public.finalize_expired_cbt_attempts() from public, anon, authenticated;
grant execute on function public.finalize_expired_cbt_attempts() to service_role;

do $schedule$
begin
  if exists (select 1 from cron.job where jobname = 'richest-cbt-expired-attempts') then
    perform cron.unschedule(jobid)
    from cron.job
    where jobname = 'richest-cbt-expired-attempts';
  end if;
  perform cron.schedule(
    'richest-cbt-expired-attempts',
    '* * * * *',
    'select public.finalize_expired_cbt_attempts();'
  );
end;
$schedule$;

commit;
