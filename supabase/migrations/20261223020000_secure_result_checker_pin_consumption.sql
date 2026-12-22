create or replace function public.consume_result_checker_pin(p_pin_id uuid)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  consumed boolean := false;
begin
  update public.cbt_result_checker_pins
     set use_count = use_count + 1,
         last_used_at = now()
   where id = p_pin_id
     and is_active = true
     and use_count < max_uses
     and (expires_at is null or expires_at > now())
  returning true into consumed;

  return coalesce(consumed, false);
end;
$$;

revoke all on function public.consume_result_checker_pin(uuid) from public, anon, authenticated;
grant execute on function public.consume_result_checker_pin(uuid) to service_role;