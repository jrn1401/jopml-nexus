-- Supabase-Ersatz für nx_for_all.sql (läuft nach plans_stub.sql + nx_plans.sql, mehrfach ausführbar).
create table if not exists public.cc_links(id uuid primary key default gen_random_uuid(), slug text unique, target text, label text, channel text, event_id uuid, clicks int default 0, last_click timestamptz, created_at timestamptz default now());
create table if not exists public.cc_link_hits(id bigint generated always as identity primary key, link_id uuid, ts timestamptz default now(), device text, ref text);
create table if not exists public.nx_ai_usage(owner_id uuid, day date, requests int default 0, tokens bigint default 0, primary key (owner_id, day));
create table if not exists public.cc_shares(owner_id uuid);
create table if not exists public.cc_connections(owner_id uuid);
create table if not exists public.nx_ai_memory(owner_id uuid);
create table if not exists public.cc_web_sites(owner_id uuid, source text);
create table if not exists public.nx_gradebook(owner_id uuid);
grant select, insert, update, delete on public.nx_projects to authenticated;
insert into public.cc_links(slug, target) values ('admin-link', 'https://example.org/admin') on conflict do nothing;
