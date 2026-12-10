-- JOPML Nexus – App-Zentrale: Apps verbinden sich mit einem Verbindungsschlüssel, kalibrieren sich
-- (melden Befehle, Kennzahlen, Daten), schicken Heartbeats, Prozesse, Logs und Daten und holen Befehle ab.
-- Sicherheit:
--   * Schlüssel werden nur als SHA-256-Hash gespeichert; der Klartext wird genau einmal angezeigt.
--   * Jede Person sieht nur ihre eigenen Apps (RLS owner_id = auth.uid()).
--   * Schreiben aus dem Browser nur über die RPCs unten (SECURITY DEFINER, prüfen den Besitzer).
--   * Die Apps selbst schreiben nur über die Edge Function nx-apps (service_role).

create table if not exists public.nx_apps (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  description text check (char_length(description) <= 500),
  status text not null default 'neu' check (status in ('neu','online','offline','warnung','fehler')),
  status_text text check (char_length(status_text) <= 300),
  version text check (char_length(version) <= 40),
  platform text check (char_length(platform) <= 80),
  host text check (char_length(host) <= 120),
  capabilities jsonb not null default '{}'::jsonb,
  metrics jsonb not null default '{}'::jsonb,
  processes jsonb not null default '[]'::jsonb,
  poll_seconds int not null default 30 check (poll_seconds between 5 and 3600),
  calibrated_at timestamptz,
  last_seen timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists nx_apps_owner on public.nx_apps(owner_id);

create table if not exists public.nx_app_keys (
  id uuid primary key default gen_random_uuid(),
  app_id uuid not null references public.nx_apps(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('connect','session')),
  prefix text not null,
  key_hash text not null unique,
  scopes text[] not null default '{heartbeat,logs,data,commands}',
  auto_rotate boolean not null default true,
  parent_id uuid references public.nx_app_keys(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index if not exists nx_app_keys_app on public.nx_app_keys(app_id);

create table if not exists public.nx_app_metrics (
  id bigint generated always as identity primary key,
  app_id uuid not null references public.nx_apps(id) on delete cascade,
  owner_id uuid not null,
  at timestamptz not null default now(),
  data jsonb not null
);
create index if not exists nx_app_metrics_app_at on public.nx_app_metrics(app_id, at desc);

create table if not exists public.nx_app_logs (
  id bigint generated always as identity primary key,
  app_id uuid not null references public.nx_apps(id) on delete cascade,
  owner_id uuid not null,
  at timestamptz not null default now(),
  level text not null default 'info' check (level in ('debug','info','warn','error')),
  source text check (char_length(source) <= 80),
  message text not null check (char_length(message) <= 2000),
  data jsonb
);
create index if not exists nx_app_logs_app_at on public.nx_app_logs(app_id, at desc);

create table if not exists public.nx_app_data (
  app_id uuid not null references public.nx_apps(id) on delete cascade,
  owner_id uuid not null,
  key text not null check (char_length(key) between 1 and 80),
  value jsonb,
  updated_at timestamptz not null default now(),
  primary key (app_id, key)
);

create table if not exists public.nx_app_commands (
  id uuid primary key default gen_random_uuid(),
  app_id uuid not null references public.nx_apps(id) on delete cascade,
  owner_id uuid not null,
  action text not null check (char_length(action) between 1 and 80),
  params jsonb not null default '{}'::jsonb,
  status text not null default 'offen' check (status in ('offen','abgeholt','ok','fehler','abgelehnt','abgelaufen','abgebrochen')),
  message text check (char_length(message) <= 500),
  result jsonb,
  created_at timestamptz not null default now(),
  picked_at timestamptz,
  done_at timestamptz,
  expires_at timestamptz not null default now() + interval '1 hour'
);
create index if not exists nx_app_commands_app on public.nx_app_commands(app_id, created_at desc);
create index if not exists nx_app_commands_open on public.nx_app_commands(app_id) where status = 'offen';

-- ---------- RLS: nur lesen, nur eigene Zeilen ----------
alter table public.nx_apps enable row level security;
alter table public.nx_app_keys enable row level security;
alter table public.nx_app_metrics enable row level security;
alter table public.nx_app_logs enable row level security;
alter table public.nx_app_data enable row level security;
alter table public.nx_app_commands enable row level security;

do $$ declare t text; begin
  foreach t in array array['nx_apps','nx_app_keys','nx_app_metrics','nx_app_logs','nx_app_data','nx_app_commands'] loop
    execute format('drop policy if exists %I on public.%I', t || '_own_read', t);
    execute format('create policy %I on public.%I for select to authenticated using (owner_id = (select auth.uid()))', t || '_own_read', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
grant select on public.nx_apps, public.nx_app_metrics, public.nx_app_logs, public.nx_app_data, public.nx_app_commands to authenticated;
-- Der Hash bleibt auch für den Besitzer unsichtbar
grant select (id, app_id, owner_id, kind, prefix, scopes, auto_rotate, parent_id, created_at, expires_at, last_used_at, revoked_at) on public.nx_app_keys to authenticated;
drop policy if exists nx_apps_own_delete on public.nx_apps;
create policy nx_apps_own_delete on public.nx_apps for delete to authenticated using (owner_id = (select auth.uid()));
grant delete on public.nx_apps to authenticated;

-- ---------- Hilfen ----------
create or replace function public.nx_app_hash(p_key text) returns text
language sql immutable set search_path = '' as $$ select encode(extensions.digest(p_key, 'sha256'), 'hex') $$;
revoke all on function public.nx_app_hash(text) from public, anon, authenticated;

create or replace function public.nx_app_scopes_ok(p text[]) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(array_length(p, 1), 0) > 0 and p <@ array['heartbeat','logs','data','commands']::text[] $$;

-- Erzeugt einen neuen Verbindungsschlüssel (Klartext nur im Rückgabewert)
create or replace function public.nx_app_issue_connect(p_app uuid, p_owner uuid, p_scopes text[], p_auto boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare k text := 'nxk_' || encode(extensions.gen_random_bytes(24), 'hex'); kid uuid;
begin
  insert into public.nx_app_keys(app_id, owner_id, kind, prefix, key_hash, scopes, auto_rotate)
  values (p_app, p_owner, 'connect', left(k, 12), public.nx_app_hash(k), p_scopes, coalesce(p_auto, true)) returning id into kid;
  return jsonb_build_object('key_id', kid, 'key', k, 'prefix', left(k, 12));
end $$;
revoke all on function public.nx_app_issue_connect(uuid, uuid, text[], boolean) from public, anon, authenticated;

create or replace function public.nx_app_mine(p_app uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (select 1 from public.nx_apps where id = p_app and owner_id = auth.uid()) $$;

-- ---------- RPCs für die Nexus-Oberfläche ----------
create or replace function public.nx_app_create(p_name text, p_description text default null, p_scopes text[] default '{heartbeat,logs,data,commands}', p_auto_rotate boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); aid uuid; k jsonb;
begin
  if uid is null or coalesce((select is_anonymous from auth.users where id = uid), false) then raise exception 'Bitte mit Google anmelden'; end if;
  if char_length(trim(coalesce(p_name, ''))) = 0 then raise exception 'Name fehlt'; end if;
  if not public.nx_app_scopes_ok(p_scopes) then raise exception 'Ungültige Rechte'; end if;
  if (select count(*) from public.nx_apps where owner_id = uid) >= 50 then raise exception 'Höchstens 50 Apps pro Konto'; end if;
  insert into public.nx_apps(owner_id, name, description) values (uid, left(trim(p_name), 80), nullif(left(trim(coalesce(p_description, '')), 500), '')) returning id into aid;
  k := public.nx_app_issue_connect(aid, uid, p_scopes, p_auto_rotate);
  return k || jsonb_build_object('app_id', aid);
end $$;

create or replace function public.nx_app_update(p_app uuid, p_name text, p_description text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.nx_app_mine(p_app) then raise exception 'nicht erlaubt'; end if;
  update public.nx_apps set name = left(trim(p_name), 80), description = nullif(left(trim(coalesce(p_description, '')), 500), ''), updated_at = now()
  where id = p_app and char_length(trim(coalesce(p_name, ''))) > 0;
end $$;

-- Neuer Verbindungsschlüssel = Rotation. Alte Verbindungsschlüssel laufen nach p_grace_hours ab (0 = sofort).
create or replace function public.nx_app_key_rotate(p_app uuid, p_scopes text[] default null, p_grace_hours int default 24)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s text[]; a boolean;
begin
  if not public.nx_app_mine(p_app) then raise exception 'nicht erlaubt'; end if;
  select coalesce(p_scopes, scopes), auto_rotate into s, a from public.nx_app_keys
   where app_id = p_app and kind = 'connect' order by created_at desc limit 1;
  s := coalesce(s, p_scopes, '{heartbeat,logs,data,commands}');
  if not public.nx_app_scopes_ok(s) then raise exception 'Ungültige Rechte'; end if;
  update public.nx_app_keys set expires_at = least(coalesce(expires_at, 'infinity'), now() + make_interval(hours => greatest(0, least(coalesce(p_grace_hours, 24), 168))))
   where app_id = p_app and kind = 'connect' and revoked_at is null;
  return public.nx_app_issue_connect(p_app, auth.uid(), s, coalesce(a, true));
end $$;

-- Widerruft einen Schlüssel; bei einem Verbindungsschlüssel auch alle daraus entstandenen Sitzungen
create or replace function public.nx_app_key_revoke(p_key uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare aid uuid;
begin
  select app_id into aid from public.nx_app_keys where id = p_key;
  if aid is null or not public.nx_app_mine(aid) then raise exception 'nicht erlaubt'; end if;
  update public.nx_app_keys set revoked_at = now() where (id = p_key or parent_id = p_key) and revoked_at is null;
end $$;

-- Notaus: alle Schlüssel und Sitzungen einer App sperren
create or replace function public.nx_app_lock(p_app uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.nx_app_mine(p_app) then raise exception 'nicht erlaubt'; end if;
  update public.nx_app_keys set revoked_at = now() where app_id = p_app and revoked_at is null;
  update public.nx_apps set status = 'offline', status_text = 'Gesperrt (alle Schlüssel widerrufen)', updated_at = now() where id = p_app;
end $$;

-- Befehl an eine App schicken. Erlaubt: „ping“ und alle Befehle, die die App beim Kalibrieren gemeldet hat.
create or replace function public.nx_app_command(p_app uuid, p_action text, p_params jsonb default '{}'::jsonb, p_ttl_minutes int default 60)
returns uuid language plpgsql security definer set search_path = '' as $$
declare caps jsonb; cid uuid;
begin
  if not public.nx_app_mine(p_app) then raise exception 'nicht erlaubt'; end if;
  select capabilities into caps from public.nx_apps where id = p_app;
  if p_action <> 'ping' and not exists (select 1 from jsonb_array_elements(coalesce(caps->'commands', '[]'::jsonb)) c where c->>'name' = p_action) then
    raise exception 'Die App kennt den Befehl „%“ nicht', p_action;
  end if;
  if jsonb_typeof(coalesce(p_params, '{}'::jsonb)) <> 'object' or octet_length(coalesce(p_params, '{}'::jsonb)::text) > 20000 then raise exception 'Parameter ungültig'; end if;
  if (select count(*) from public.nx_app_commands where app_id = p_app and status = 'offen') >= 50 then raise exception 'Zu viele offene Befehle'; end if;
  insert into public.nx_app_commands(app_id, owner_id, action, params, expires_at)
  values (p_app, auth.uid(), p_action, coalesce(p_params, '{}'::jsonb), now() + make_interval(mins => greatest(1, least(coalesce(p_ttl_minutes, 60), 1440))))
  returning id into cid;
  return cid;
end $$;

create or replace function public.nx_app_command_cancel(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare aid uuid;
begin
  select app_id into aid from public.nx_app_commands where id = p_id;
  if aid is null or not public.nx_app_mine(aid) then raise exception 'nicht erlaubt'; end if;
  update public.nx_app_commands set status = 'abgebrochen', done_at = now() where id = p_id and status = 'offen';
end $$;

do $$ declare f text; begin
  foreach f in array array['nx_app_create(text,text,text[],boolean)','nx_app_update(uuid,text,text)','nx_app_key_rotate(uuid,text[],integer)',
    'nx_app_key_revoke(uuid)','nx_app_lock(uuid)','nx_app_command(uuid,text,jsonb,integer)','nx_app_command_cancel(uuid)','nx_app_mine(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ---------- Pflege ----------
create or replace function public.nx_apps_maintain()
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.nx_apps set status = 'offline', status_text = coalesce(status_text, 'Kein Heartbeat mehr'), updated_at = now()
   where status in ('online','warnung','fehler') and last_seen < now() - make_interval(secs => greatest(poll_seconds * 3, 90));
  update public.nx_app_commands set status = 'abgelaufen', done_at = now() where status in ('offen','abgeholt') and expires_at < now();
  delete from public.nx_app_keys where kind = 'session' and (expires_at < now() - interval '2 days' or revoked_at < now() - interval '2 days');
  delete from public.nx_app_logs where at < now() - interval '14 days';
  delete from public.nx_app_metrics where at < now() - interval '7 days';
  delete from public.nx_app_commands where created_at < now() - interval '30 days';
end $$;
revoke all on function public.nx_apps_maintain() from public, anon, authenticated;

select cron.unschedule('nx_apps_5m') where exists (select 1 from cron.job where jobname = 'nx_apps_5m');
select cron.schedule('nx_apps_5m', '*/5 * * * *', 'select public.nx_apps_maintain()');
