-- Super Admin Danger Zone: consistent database snapshots and controlled reset/wipe.
create or replace function public.richest_export_public_data()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  item record;
  rows_json jsonb;
  snapshot jsonb := '{}'::jsonb;
begin
  if coalesce(current_setting('request.jwt.claim.role',true),'') <> 'service_role' then raise exception 'Service role required.'; end if;
  for item in
    select table_name
    from information_schema.tables
    where table_schema = 'public' and table_type = 'BASE TABLE' and table_name not in ('spatial_ref_sys','geometry_columns','geography_columns','raster_columns','raster_overviews')
    order by table_name
  loop
    execute format('select coalesce(jsonb_agg(to_jsonb(t)), ''[]''::jsonb) from public.%I t', item.table_name)
      into rows_json;
    snapshot := snapshot || jsonb_build_object(item.table_name, rows_json);
  end loop;
  return jsonb_build_object('format','richest-public-database-backup-v1','createdAt',clock_timestamp(),'tables',snapshot);
end;
$$;

create or replace function public.richest_reset_system_settings(p_actor_id uuid)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if coalesce(current_setting('request.jwt.claim.role',true),'') <> 'service_role' then raise exception 'Service role required.'; end if;
  if not exists (
    select 1 from public.cbt_admin_profiles
    where user_id = p_actor_id and role = 'super_admin' and status = 'active'
  ) then
    raise exception 'Only an active Super Admin can reset system settings.';
  end if;
  delete from public.cbt_settings;
  insert into public.cbt_settings(key,value,updated_by,updated_at)
  values ('grade_bands','[]'::jsonb,p_actor_id,now())
  on conflict (key) do update set value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at;
  insert into public.cbt_audit_logs(actor_id,action,entity_type,metadata)
  values (p_actor_id,'danger_zone_system_settings_reset','system_settings',jsonb_build_object('scope','settings_only'));
  return true;
end;
$$;

create or replace function public.richest_wipe_public_data(p_actor_id uuid)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  item record;
  table_list text;
  preserved_profile jsonb;
begin
  if coalesce(current_setting('request.jwt.claim.role',true),'') <> 'service_role' then raise exception 'Service role required.'; end if;
  select to_jsonb(p) into preserved_profile
  from public.cbt_admin_profiles p
  where p.user_id=p_actor_id and p.role='super_admin' and p.status='active'
  limit 1;
  if preserved_profile is null then
    raise exception 'Only an active Super Admin can clear school records.';
  end if;

  select string_agg(format('%I.%I','public',table_name), ', ')
    into table_list
  from information_schema.tables
  where table_schema='public' and table_type='BASE TABLE' and table_name not in ('spatial_ref_sys','geometry_columns','geography_columns','raster_columns','raster_overviews');

  if table_list is not null then
    execute 'truncate table ' || table_list || ' restart identity cascade';
  end if;

  insert into public.cbt_admin_profiles
  select (jsonb_populate_record(null::public.cbt_admin_profiles,preserved_profile)).*;

  insert into public.cbt_audit_logs(actor_id,action,entity_type,metadata)
  values (p_actor_id,'danger_zone_all_school_records_deleted','system',jsonb_build_object('preservedSuperAdmin',true,'backupRequiredBeforeWipe',true));
  return true;
end;
$$;

revoke all on function public.richest_export_public_data() from public, anon, authenticated;
revoke all on function public.richest_reset_system_settings(uuid) from public, anon, authenticated;
revoke all on function public.richest_wipe_public_data(uuid) from public, anon, authenticated;
grant execute on function public.richest_export_public_data() to service_role;
grant execute on function public.richest_reset_system_settings(uuid) to service_role;
grant execute on function public.richest_wipe_public_data(uuid) to service_role;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('richest-system-backups','richest-system-backups',false,524288000,null)
on conflict (id) do nothing;
