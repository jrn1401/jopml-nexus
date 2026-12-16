-- Supabase-Ersatz für nx_plans.sql (unabhängig von anderen Ersatz-Dateien, mehrfach ausführbar).
create or replace function auth.uid() returns uuid language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub',
                  nullif(current_setting('test.uid', true), ''))::uuid $$;
create or replace function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}') $$;
create table if not exists public.nx_projects(id uuid primary key default gen_random_uuid(), owner_id uuid not null default auth.uid(), name text not null default 'p');
create table if not exists public.nx_tasks(id uuid primary key default gen_random_uuid(), owner_id uuid not null default auth.uid(), title text not null, note text not null default '', due timestamptz, priority int not null default 1, done boolean not null default false, done_at timestamptz, created_at timestamptz default now(), reminded_at timestamptz, status text);
create table if not exists public.nx_events(id uuid primary key default gen_random_uuid(), owner_id uuid not null default auth.uid(), name text not null, description text not null default '', location text not null default '', event_date timestamptz, status text not null default 'planning', capacity int, ticket_price numeric, budget numeric, tickets jsonb not null default '{}', nx_project_id uuid, created_at timestamptz default now(), updated_at timestamptz default now(), calc jsonb);
create table if not exists public.nx_event_items(id uuid primary key default gen_random_uuid(), event_id uuid not null, owner_id uuid not null default auth.uid(), kind text not null, title text not null, note text not null default '', at timestamptz, ends_at timestamptz, amount numeric, done boolean not null default false, assignee text, created_at timestamptz default now(), status text, contact text, url text, actual numeric, paid boolean not null default false);
create table if not exists public.nx_sites(id uuid primary key default gen_random_uuid(), owner_id uuid not null default auth.uid(), slug text not null, title text not null, template text not null default 'custom', data jsonb not null default '{}', html text not null default '', published boolean not null default false, views int not null default 0, created_at timestamptz default now(), updated_at timestamptz default now());
create table if not exists public.nx_drawings(id uuid primary key default gen_random_uuid(), owner_id uuid not null default auth.uid(), title text not null default 'Unbenannte Zeichnung', project_id uuid, project_name text, favorite boolean not null default false, tags text[] not null default '{}', content jsonb not null default '{}', thumb text, element_count int not null default 0, rev int not null default 1, share_token text, deleted_at timestamptz, created_at timestamptz default now(), updated_at timestamptz default now(), updated_by uuid);
create table if not exists public.jopml_ai_settings(id int primary key, daily_requests int, max_answer int, daily_tokens int, global_requests int, global_tokens bigint);
insert into public.jopml_ai_settings values (1, 30, 1000, null, 2000, null) on conflict do nothing;
create table if not exists public.jopml_ai_limits(user_id uuid primary key, daily_limit int, set_by uuid, updated_at timestamptz default now(), max_answer int, daily_tokens int);
create table if not exists public.jopml_ai_usage(user_id uuid, day date, hits int default 0, tokens bigint default 0, primary key (user_id, day));
create table if not exists public.jopml_ai_global(day date primary key, hits int default 0);
create table if not exists public.jopml_ai_log(day date, tokens bigint);
grant select, insert, update, delete on public.nx_tasks, public.nx_events, public.nx_event_items, public.nx_sites, public.nx_drawings to authenticated;
-- Trigger anlegen (Funktionen kommen aus der Migration; Platzhalter, falls noch nicht vorhanden)
do $$ begin
  if to_regproc('public._nx_tasks_guard') is null then
    create function public._nx_tasks_guard() returns trigger language plpgsql as 'begin return new; end';
    create function public._nx_events_guard() returns trigger language plpgsql as 'begin return new; end';
    create function public._nx_event_items_guard() returns trigger language plpgsql as 'begin return new; end';
  end if;
  if to_regproc('public._nx_sites_guard') is null then create function public._nx_sites_guard() returns trigger language plpgsql as 'begin return new; end'; end if;
end $$;
drop trigger if exists nx_tasks_guard on public.nx_tasks;
create trigger nx_tasks_guard before insert or update on public.nx_tasks for each row execute function public._nx_tasks_guard();
drop trigger if exists nx_events_guard on public.nx_events;
create trigger nx_events_guard before insert or update on public.nx_events for each row execute function public._nx_events_guard();
drop trigger if exists nx_event_items_guard on public.nx_event_items;
create trigger nx_event_items_guard before insert or update on public.nx_event_items for each row execute function public._nx_event_items_guard();
drop trigger if exists nx_sites_guard on public.nx_sites;
create trigger nx_sites_guard before insert or update on public.nx_sites for each row execute function public._nx_sites_guard();
