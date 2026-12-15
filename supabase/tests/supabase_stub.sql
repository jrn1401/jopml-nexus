-- Minimaler Supabase-Ersatz (auth, extensions, cron, Realtime-Publikation, App-Zentrale-Auszug) für lokale SQL-Tests.
do $$ declare r text; begin foreach r in array array['anon','authenticated','service_role'] loop
  if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I nologin', r); end if; end loop; end $$;
create schema extensions; create extension pgcrypto schema extensions;
create schema auth;
create table auth.users(id uuid primary key, email text, is_anonymous boolean default false, email_confirmed_at timestamptz default now(), banned_until timestamptz);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true),'')::uuid $$;
grant usage on schema auth, extensions to anon, authenticated;
grant usage on schema public to anon, authenticated;
create function public.cc_is_admin() returns boolean language sql stable as $$ select auth.uid() = '00000000-0000-0000-0000-0000000000a1'::uuid $$;
create table public.nx_apps(id uuid primary key default gen_random_uuid(), owner_id uuid, name text, status text default 'neu', status_text text, version text, platform text, host text, capabilities jsonb default '{}', metrics jsonb default '{}', processes jsonb default '[]', last_seen timestamptz);
create table public.nx_app_logs(id bigint generated always as identity primary key, app_id uuid, owner_id uuid, at timestamptz default now(), level text, source text, message text, data jsonb);
create table public.nx_app_data(app_id uuid, key text, value jsonb);
create table public.nx_app_commands(id uuid primary key default gen_random_uuid(), app_id uuid, owner_id uuid, action text, params jsonb, status text default 'offen', message text, result jsonb, created_at timestamptz default now(), done_at timestamptz);
create function public.nx_app_mine(p uuid) returns boolean language sql stable security definer set search_path='' as $$ select exists(select 1 from public.nx_apps where id=p and owner_id=auth.uid()) $$;
create schema cron; create table cron.job(jobname text);
create function cron.schedule(a text,b text,c text) returns int language sql as $$ insert into cron.job values (a); select 1 $$;
create function cron.unschedule(a text) returns int language sql as $$ delete from cron.job where jobname=a; select 1 $$;
create publication supabase_realtime;
insert into auth.users(id,email) values ('00000000-0000-0000-0000-0000000000a1','admin@x'),('00000000-0000-0000-0000-0000000000b1','user@x'),('00000000-0000-0000-0000-0000000000b2','user2@x');
insert into auth.users(id,email,is_anonymous) values ('00000000-0000-0000-0000-0000000000c1',null,true);
