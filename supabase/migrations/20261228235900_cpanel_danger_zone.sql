-- CPanel Danger Zone: safe settings reset, full tenant-data export and tenant-data purge.
-- These RPCs are callable only by the service role; the Edge Function enforces active Super Admin identity.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('system-backups', 'system-backups', false, 1073741824, array['application/zip'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.richest_export_all_public_data()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  t record;
  rows_json jsonb;
  all_tables jsonb := '{}'::jsonb;
begin
  for t in
    select table_name
    from information_schema.tables
    where table_schema = 'public' and table_type = 'BASE TABLE'
    order by table_name
  loop
    execute format(
      'select coalesce(jsonb_agg(to_jsonb(row_data)), ''[]''::jsonb) from public.%I as row_data',
      t.table_name
    ) into rows_json;
    all_tables := all_tables || jsonb_build_object(t.table_name, coalesce(rows_json, '[]'::jsonb));
  end loop;
  return jsonb_build_object(
    'format', 'richest-full-backup-v1',
    'exported_at', now(),
    'database', all_tables
  );
end;
$$;

create or replace function public.richest_reset_system_settings()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  default_public_content jsonb;
begin
  delete from public.cbt_settings;
  default_public_content := jsonb_build_object(
    'broadcast', '',
    'news', '[]'::jsonb,
    'noticeBoard', '[]'::jsonb,
    'notifications', '[]'::jsonb,
    'portal', jsonb_build_object(
      'heroTitle', '', 'heroDescription', '', 'aboutIntro', '',
      'vision', '', 'mission', '', 'broadcastLabel', 'COLLEGE BROADCAST'
    ),
    'maintenance', jsonb_build_object(
      'enabled', false,
      'message', 'The portal is temporarily unavailable while scheduled maintenance is in progress.',
      'until', ''
    ),
    'updatedAt', now()
  );
  insert into public.cbt_settings(key, value, updated_at)
  values
    ('grade_bands', '[{"grade":"A","remark":"PASS","minimum":70},{"grade":"B","remark":"PASS","minimum":60},{"grade":"C","remark":"PASS","minimum":50},{"grade":"D","remark":"PASS","minimum":45},{"grade":"E","remark":"PASS","minimum":40},{"grade":"F","remark":"FAIL","minimum":0}]'::jsonb, now()),
    ('admission_template', jsonb_build_object(
      'title','OFFER OF ADMISSION',
      'openingLine','We are pleased to offer you admission into the programme stated below at the College.',
      'body','Please comply with the College registration requirements and academic regulations. We congratulate you on this offer and wish you success in your studies.',
      'signatoryName','The Registrar',
      'signatoryTitle','Registrar'
    ), now()),
    ('public_site_content', default_public_content, now());
  return jsonb_build_object('success', true, 'reset', 'system_settings', 'preserved_records', true);
end;
$$;

create or replace function public.richest_delete_all_records()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  table_list text;
  table_names jsonb;
  preserved_count integer;
  deleted_auth_users bigint := 0;
begin
  if to_regclass('public.cbt_admin_profiles') is null then
    raise exception 'Super Admin profile table is missing; refusing to continue.';
  end if;

  drop table if exists pg_temp.richest_preserved_super_admins;
  create temporary table richest_preserved_super_admins on commit drop as
    select * from public.cbt_admin_profiles where role = 'super_admin';
  -- Remove references to course rows that will be purged, while retaining Super Admin identities and permissions.
  update pg_temp.richest_preserved_super_admins
    set assigned_course_id = null, assigned_department = '', assigned_levels = array[]::text[];
  select count(*) into preserved_count from pg_temp.richest_preserved_super_admins;
  if preserved_count < 1 then
    raise exception 'No Super Admin account is available to preserve; refusing to delete records.';
  end if;

  select jsonb_agg(table_name order by table_name) into table_names
  from information_schema.tables
  where table_schema = 'public' and table_type = 'BASE TABLE';

  select string_agg(format('%I.%I', table_schema, table_name), ', ' order by table_name)
    into table_list
  from information_schema.tables
  where table_schema = 'public' and table_type = 'BASE TABLE';

  if table_list is not null then
    execute 'truncate table ' || table_list || ' restart identity cascade';
  end if;

  -- Remove stale course references because the course catalogue was intentionally cleared.
  update pg_temp.richest_preserved_super_admins set assigned_course_id = null;

  insert into public.cbt_admin_profiles
  select * from pg_temp.richest_preserved_super_admins;

  -- Recreate clean default system configuration so the empty portal remains operational.
  perform public.richest_reset_system_settings();

  delete from auth.users u
  where not exists (
    select 1 from public.cbt_admin_profiles p
    where p.user_id = u.id and p.role = 'super_admin'
  );
  get diagnostics deleted_auth_users = row_count;

  return jsonb_build_object(
    'success', true,
    'deleted_tables', coalesce(table_names, '[]'::jsonb),
    'preserved_super_admin_accounts', preserved_count,
    'deleted_auth_accounts', deleted_auth_users,
    'message', 'Portal records were cleared. Super Admin access and database structure were preserved.'
  );
end;
$$;

revoke all on function public.richest_export_all_public_data() from public, anon, authenticated;
revoke all on function public.richest_reset_system_settings() from public, anon, authenticated;
revoke all on function public.richest_delete_all_records() from public, anon, authenticated;
grant execute on function public.richest_export_all_public_data() to service_role;
grant execute on function public.richest_reset_system_settings() to service_role;
grant execute on function public.richest_delete_all_records() to service_role;
