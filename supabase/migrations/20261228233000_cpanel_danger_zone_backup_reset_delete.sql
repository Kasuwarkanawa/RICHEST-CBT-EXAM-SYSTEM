-- Super Admin-only, server-side Danger Zone operations.
create or replace function public.richest_admin_export_all_data()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_table record; v_rows jsonb; v_tables jsonb := '{}'::jsonb;
begin
 if (auth.jwt() ->> 'role') is distinct from 'service_role' then raise exception 'service role required'; end if;
 for v_table in select tablename from pg_catalog.pg_tables where schemaname='public' and tablename not in ('spatial_ref_sys','geometry_columns','geography_columns','raster_columns','raster_overviews') order by tablename loop
  execute format('select coalesce(jsonb_agg(to_jsonb(t)), ''[]''::jsonb) from public.%I as t',v_table.tablename) into v_rows;
  v_tables := v_tables || jsonb_build_object(v_table.tablename,v_rows);
 end loop;
 return jsonb_build_object('format','RICHEST_PORTAL_BACKUP_V1','generatedAt',pg_catalog.now(),'schema','public','tables',v_tables);
end; $$;

create or replace function public.richest_admin_reset_system_settings(p_actor_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
 if (auth.jwt() ->> 'role') is distinct from 'service_role' then raise exception 'service role required'; end if;
 if p_actor_id is null or not exists(select 1 from public.cbt_admin_profiles where user_id=p_actor_id and role='super_admin' and status='active') then raise exception 'active Super Admin required'; end if;
 delete from public.cbt_settings;
 insert into public.cbt_settings(key,value,updated_by,updated_at) values('grade_bands','[]'::jsonb,p_actor_id,pg_catalog.now());
 return jsonb_build_object('ok',true,'reset','system_settings');
end; $$;

create or replace function public.richest_admin_delete_all_records(p_keep_user_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_profile jsonb; v_tables text;
begin
 if (auth.jwt() ->> 'role') is distinct from 'service_role' then raise exception 'service role required'; end if;
 select to_jsonb(p) into v_profile from public.cbt_admin_profiles p where p.user_id=p_keep_user_id and p.role='super_admin' and p.status='active';
 if v_profile is null then raise exception 'active Super Admin profile not found; refusing to clear records'; end if;
 select pg_catalog.string_agg(pg_catalog.format('%I.%I',schemaname,tablename),', ' order by tablename) into v_tables
 from pg_catalog.pg_tables where schemaname='public' and tablename not in ('spatial_ref_sys','geometry_columns','geography_columns','raster_columns','raster_overviews');
 if v_tables is not null then execute 'truncate table '||v_tables||' restart identity cascade'; end if;
 v_profile := v_profile || pg_catalog.jsonb_build_object('assigned_department','','assigned_course_id',null,'assigned_levels','[]'::jsonb,'photo_path',null,'status','active','role','super_admin');
 insert into public.cbt_admin_profiles select (pg_catalog.jsonb_populate_record(null::public.cbt_admin_profiles,v_profile)).*;
 insert into public.cbt_settings(key,value,updated_by,updated_at) values('grade_bands','[]'::jsonb,p_keep_user_id,pg_catalog.now());
 return pg_catalog.jsonb_build_object('ok',true,'preservedSuperAdmin',p_keep_user_id,'publicTablesCleared',true);
end; $$;

revoke all on function public.richest_admin_export_all_data() from public, anon, authenticated;
revoke all on function public.richest_admin_reset_system_settings(uuid) from public, anon, authenticated;
revoke all on function public.richest_admin_delete_all_records(uuid) from public, anon, authenticated;
grant execute on function public.richest_admin_export_all_data() to service_role;
grant execute on function public.richest_admin_reset_system_settings(uuid) to service_role;
grant execute on function public.richest_admin_delete_all_records(uuid) to service_role;
