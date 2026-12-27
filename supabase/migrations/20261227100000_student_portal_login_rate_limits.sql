-- Atomic Student Portal PIN lockout and hashed-IP request throttling.
-- All access is through the service-role Edge Function; no client Data API access.
create table if not exists public.student_portal_ip_rate_limits (
  ip_hash text primary key check (ip_hash ~ '^[0-9a-f]{64}$'),
  window_started_at timestamptz not null,
  attempt_count integer not null default 0 check (attempt_count >= 0),
  blocked_until timestamptz
);
alter table public.student_portal_ip_rate_limits enable row level security;
revoke all on table public.student_portal_ip_rate_limits from public, anon, authenticated;

create or replace function public.record_student_portal_ip_attempt(p_ip_hash text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_row public.student_portal_ip_rate_limits%rowtype;
begin
  if p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid IP hash';
  end if;

  insert into public.student_portal_ip_rate_limits(ip_hash, window_started_at, attempt_count, blocked_until)
  values (p_ip_hash, now(), 1, null)
  on conflict (ip_hash) do update set
    window_started_at = case
      when (public.student_portal_ip_rate_limits.window_started_at <= now() - interval '15 minutes' and (public.student_portal_ip_rate_limits.blocked_until is null or public.student_portal_ip_rate_limits.blocked_until <= now())) then now()
      else public.student_portal_ip_rate_limits.window_started_at end,
    attempt_count = case
      when (public.student_portal_ip_rate_limits.window_started_at <= now() - interval '15 minutes' and (public.student_portal_ip_rate_limits.blocked_until is null or public.student_portal_ip_rate_limits.blocked_until <= now())) then 1
      else public.student_portal_ip_rate_limits.attempt_count + 1 end,
    blocked_until = case
      when (public.student_portal_ip_rate_limits.window_started_at <= now() - interval '15 minutes' and (public.student_portal_ip_rate_limits.blocked_until is null or public.student_portal_ip_rate_limits.blocked_until <= now())) then null
      when public.student_portal_ip_rate_limits.blocked_until is not null then public.student_portal_ip_rate_limits.blocked_until
      when public.student_portal_ip_rate_limits.attempt_count + 1 > 120 then now() + interval '15 minutes'
      else null end
  returning * into v_row;

  return jsonb_build_object(
    'allowed', v_row.blocked_until is null and v_row.attempt_count <= 120,
    'retry_after_seconds', case when v_row.blocked_until is null then 0
      else greatest(1, ceil(extract(epoch from (v_row.blocked_until - now())))::integer) end
  );
end;
$$;

create or replace function public.record_student_portal_pin_failure(p_student_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_row public.cbt_candidates%rowtype;
begin
  update public.cbt_candidates
  set
    pin_failed_attempts = case
      when pin_locked_until is not null and pin_locked_until <= now() then 1
      else pin_failed_attempts + 1 end,
    pin_locked_until = case
      when pin_locked_until is not null and pin_locked_until <= now() then null
      when pin_failed_attempts + 1 >= 5 then coalesce(pin_locked_until, now() + interval '15 minutes')
      else null end
  where id = p_student_id and is_active = true
  returning * into v_row;

  if not found then return null; end if;
  return jsonb_build_object(
    'attempts', v_row.pin_failed_attempts,
    'locked_until', v_row.pin_locked_until,
    'locked', v_row.pin_locked_until is not null and v_row.pin_locked_until > now()
  );
end;
$$;

create or replace function public.reset_student_portal_pin_failures(p_student_id uuid)
returns boolean
language sql
security definer
set search_path = pg_catalog, public
as $$
  update public.cbt_candidates
  set pin_failed_attempts = 0, pin_locked_until = null
  where id = p_student_id and is_active = true
  returning true;
$$;

revoke all on function public.record_student_portal_ip_attempt(text) from public, anon, authenticated;
revoke all on function public.record_student_portal_pin_failure(uuid) from public, anon, authenticated;
revoke all on function public.reset_student_portal_pin_failures(uuid) from public, anon, authenticated;
grant execute on function public.record_student_portal_ip_attempt(text) to service_role;
grant execute on function public.record_student_portal_pin_failure(uuid) to service_role;
grant execute on function public.reset_student_portal_pin_failures(uuid) to service_role;
