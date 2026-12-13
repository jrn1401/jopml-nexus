-- JOPML Nexus – KI-Netz: Supabase ist Empfang und Vermittlung für KI-Anfragen der Creator Suite.
-- Rechenknoten (PCs, Oracle-Server) holen Aufgaben nur AUSGEHEND ab – kein offener Port, kein Tailscale nötig.
-- Der Oracle-Server holt fertige Ergebnisse ab, speichert sie verschlüsselt; danach wird der Inhalt hier gelöscht.
--
-- Bausteine
--   * Zugangsschlüssel nxz_…  (Admin erzeugt in Nexus; einmal einlösbar; danach an das Google-Konto gebunden)
--   * Mitglieder             (wer KI-Anfragen stellen darf; Tageslimit; sperrbar)
--   * Rechenknoten nxw_…     (Token pro Rechner; erlaubte Aufgabenarten; holt Aufgaben per RPC ab)
--   * Aufgaben               (Warteschlange mit Lease, Wiederholung, Realtime für den Auftraggeber)
--   * Agenten-Schlüssel nxg_ (für Claude-Sitzungen: eine App aus der App-Zentrale lesen und Manifest-Befehle schicken)
--
-- Sicherheit
--   * Alle Schlüssel/Token nur als SHA-256-Hash; Klartext genau einmal im Rückgabewert.
--   * Tabellen: RLS, aus dem Browser nur lesen (nur eigene Aufgaben); Schreiben nur über die RPCs unten.
--   * Rechenknoten- und Agenten-RPCs sind für anon aufrufbar, prüfen aber jeden Aufruf am Token-Hash.
--   * Admin-RPCs prüfen public.cc_is_admin().
-- Einspielen: Supabase › SQL Editor (Projekt „jopml“) – erst nach Freigabe. Mehrfach ausführbar.

-- ======================================================================================================
-- Tabellen
-- ======================================================================================================
create table if not exists public.nx_ai_invites (
  id uuid primary key default gen_random_uuid(),
  prefix text not null,
  code_hash text not null unique,
  label text check (char_length(label) <= 120),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  redeemed_by uuid references auth.users(id) on delete set null,
  redeemed_at timestamptz,
  revoked_at timestamptz
);

create table if not exists public.nx_ai_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  invite_id uuid references public.nx_ai_invites(id) on delete set null,
  joined_at timestamptz not null default now(),
  daily_limit int not null default 200 check (daily_limit between 0 and 100000),
  blocked_at timestamptz
);

create table if not exists public.nx_ai_redeem_attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  at timestamptz not null default now()
);
create index if not exists nx_ai_redeem_attempts_user on public.nx_ai_redeem_attempts(user_id, at desc);

create table if not exists public.nx_ai_workers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  role text not null default 'pc' check (role in ('pc','oracle')),
  prefix text not null,
  token_hash text not null unique,
  kinds text[] not null default '{chat,generate,embed}',
  max_parallel int not null default 1 check (max_parallel between 1 and 8),
  models text[] not null default '{}',
  info jsonb not null default '{}'::jsonb,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  last_seen timestamptz,
  revoked_at timestamptz
);

create table if not exists public.nx_ai_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('chat','generate','embed','restore')),
  model text check (model ~ '^[a-z0-9][a-z0-9._:/-]{0,80}$'),
  input jsonb,
  status text not null default 'queued' check (status in ('queued','running','done','failed','cancelled')),
  priority int not null default 2 check (priority between 1 and 3),
  worker_id uuid references public.nx_ai_workers(id) on delete set null,
  attempts int not null default 0,
  max_attempts int not null default 3,
  claimed_at timestamptz,
  lease_until timestamptz,
  partial text,
  result jsonb,
  error text check (char_length(error) <= 500),
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  archived_at timestamptz,
  archive_ref text check (char_length(archive_ref) <= 200)
);
create index if not exists nx_ai_jobs_user on public.nx_ai_jobs(user_id, created_at desc);
create index if not exists nx_ai_jobs_queue on public.nx_ai_jobs(priority desc, created_at) where status = 'queued';
create index if not exists nx_ai_jobs_running on public.nx_ai_jobs(worker_id) where status = 'running';
create index if not exists nx_ai_jobs_archive on public.nx_ai_jobs(finished_at) where archived_at is null and status in ('done','failed');

create table if not exists public.nx_ai_agent_keys (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  app_id uuid not null references public.nx_apps(id) on delete cascade,
  label text not null check (char_length(label) between 1 and 80),
  prefix text not null,
  key_hash text not null unique,
  scopes text[] not null default '{read}',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days',
  last_used_at timestamptz,
  revoked_at timestamptz
);

-- RLS: Browser liest nur eigene Aufgaben; alles andere nur über RPCs
alter table public.nx_ai_invites enable row level security;
alter table public.nx_ai_members enable row level security;
alter table public.nx_ai_redeem_attempts enable row level security;
alter table public.nx_ai_workers enable row level security;
alter table public.nx_ai_jobs enable row level security;
alter table public.nx_ai_agent_keys enable row level security;
revoke all on public.nx_ai_invites, public.nx_ai_members, public.nx_ai_redeem_attempts, public.nx_ai_workers,
  public.nx_ai_jobs, public.nx_ai_agent_keys from anon, authenticated;
drop policy if exists nx_ai_jobs_own_read on public.nx_ai_jobs;
create policy nx_ai_jobs_own_read on public.nx_ai_jobs for select to authenticated using (user_id = (select auth.uid()));
grant select (id, user_id, kind, model, input, status, priority, attempts, partial, result, error, created_at, finished_at, archived_at)
  on public.nx_ai_jobs to authenticated;

-- Realtime: Auftraggeber sieht den Fortschritt seiner Aufgaben live (RLS gilt auch für Realtime)
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'nx_ai_jobs') then
    execute 'alter publication supabase_realtime add table public.nx_ai_jobs';
  end if;
end $$;

-- ======================================================================================================
-- Hilfen
-- ======================================================================================================
create or replace function public.nx_ai_hash(p text) returns text
language sql immutable set search_path = '' as $$ select encode(extensions.digest(p, 'sha256'), 'hex') $$;

create or replace function public.nx_ai_new_secret(p_prefix text) returns text
language sql volatile set search_path = '' as $$ select p_prefix || encode(extensions.gen_random_bytes(24), 'hex') $$;

create or replace function public.nx_ai_google_uid() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null or coalesce((select is_anonymous from auth.users where id = uid), true) then
    raise exception 'Bitte mit Google anmelden';
  end if;
  return uid;
end $$;

create or replace function public.nx_ai_need_admin() returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.cc_is_admin() then raise exception 'Nur für Admins'; end if;
  return auth.uid();
end $$;

-- Rechenknoten am Token erkennen (gesperrt/widerrufen → Fehler)
create or replace function public.nx_ai_worker_auth(p_token text) returns public.nx_ai_workers
language plpgsql security definer set search_path = '' as $$
declare w public.nx_ai_workers;
begin
  if p_token is null or p_token !~ '^nxw_[0-9a-f]{48}$' then raise exception 'Token ungültig'; end if;
  select * into w from public.nx_ai_workers where token_hash = public.nx_ai_hash(p_token) and revoked_at is null;
  if w.id is null then raise exception 'Token ungültig oder widerrufen'; end if;
  if w.last_seen is null or w.last_seen < now() - interval '15 seconds' then
    update public.nx_ai_workers set last_seen = now() where id = w.id;
  end if;
  return w;
end $$;

-- Abgelaufene Leases zurück in die Warteschlange (bzw. „failed“ nach max_attempts)
create or replace function public.nx_ai_requeue_expired() returns void
language sql security definer set search_path = '' as $$
  update public.nx_ai_jobs
     set status = case when attempts >= max_attempts then 'failed' else 'queued' end,
         error = case when attempts >= max_attempts then 'Zeitüberschreitung: kein Rechenknoten hat die Aufgabe beendet' else error end,
         finished_at = case when attempts >= max_attempts then now() else finished_at end,
         worker_id = case when attempts >= max_attempts then worker_id else null end,
         lease_until = null, partial = null
   where status = 'running' and lease_until < now();
$$;

-- ======================================================================================================
-- Mitglieder (Creator Suite · KI)
-- ======================================================================================================
create or replace function public.nx_ai_me() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid(); m public.nx_ai_members; used int;
begin
  if uid is null then return jsonb_build_object('signed_in', false); end if;
  select * into m from public.nx_ai_members where user_id = uid;
  select count(*) into used from public.nx_ai_jobs where user_id = uid and kind <> 'restore' and created_at > now() - interval '1 day';
  return jsonb_build_object('signed_in', true,
    'google', not coalesce((select is_anonymous from auth.users where id = uid), true),
    'member', m.user_id is not null, 'blocked', m.blocked_at is not null,
    'admin', public.cc_is_admin(), 'daily_limit', m.daily_limit, 'used_today', used);
end $$;

-- Zugangsschlüssel einlösen: atomar, einmalig, an das angemeldete Google-Konto gebunden
create or replace function public.nx_ai_redeem(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.nx_ai_google_uid(); code text := lower(trim(coalesce(p_code, ''))); inv uuid;
begin
  if exists (select 1 from public.nx_ai_members where user_id = uid) then
    return jsonb_build_object('ok', true, 'already', true);
  end if;
  if (select count(*) from public.nx_ai_redeem_attempts where user_id = uid and at > now() - interval '1 hour') >= 5 then
    raise exception 'Zu viele Versuche – bitte in einer Stunde erneut versuchen';
  end if;
  if code ~ '^nxz_[0-9a-f]{48}$' then
    update public.nx_ai_invites set redeemed_by = uid, redeemed_at = now()
     where code_hash = public.nx_ai_hash(code) and redeemed_by is null and revoked_at is null and expires_at > now()
     returning id into inv;
  end if;
  if inv is null then
    -- kein raise: sonst würde der Fehlversuch mit zurückgerollt und die Bremse wirkte nie
    insert into public.nx_ai_redeem_attempts(user_id) values (uid);
    return jsonb_build_object('ok', false, 'error', 'Schlüssel ungültig, abgelaufen oder schon benutzt');
  end if;
  insert into public.nx_ai_members(user_id, invite_id) values (uid, inv);
  return jsonb_build_object('ok', true, 'already', false);
end $$;

create or replace function public.nx_ai_need_member() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := public.nx_ai_google_uid(); m public.nx_ai_members;
begin
  select * into m from public.nx_ai_members where user_id = uid;
  if m.user_id is null then raise exception 'Noch nicht freigeschaltet – bitte Zugangsschlüssel einlösen'; end if;
  if m.blocked_at is not null then raise exception 'Zugang gesperrt'; end if;
  return uid;
end $$;

-- Welche Modelle gerade erreichbar sind (Knoten mit Lebenszeichen in den letzten 2 Minuten)
create or replace function public.nx_ai_models() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.nx_ai_need_member();
  return coalesce((
    select jsonb_agg(jsonb_build_object('model', m, 'nodes', n, 'always_on', ao) order by m)
      from (select unnest(models) m, count(*) n, bool_or(role = 'oracle') ao
              from public.nx_ai_workers
             where revoked_at is null and last_seen > now() - interval '2 minutes'
               and kinds && array['chat','generate','embed']
             group by 1) s), '[]'::jsonb);
end $$;

create or replace function public.nx_ai_submit(p_kind text, p_model text, p_input jsonb, p_priority int default 2)
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.nx_ai_need_member(); lim int; jid uuid;
begin
  if p_kind not in ('chat','generate','embed') then raise exception 'Unbekannte Aufgabenart'; end if;
  if p_model is null or p_model !~ '^[a-z0-9][a-z0-9._:/-]{0,80}$' then raise exception 'Modellname ungültig'; end if;
  if p_input is null or jsonb_typeof(p_input) <> 'object' or octet_length(p_input::text) > 65536 then
    raise exception 'Anfrage leer oder größer als 64 KB';
  end if;
  select daily_limit into lim from public.nx_ai_members where user_id = uid;
  if (select count(*) from public.nx_ai_jobs where user_id = uid and kind <> 'restore' and created_at > now() - interval '1 day') >= lim then
    raise exception 'Tageslimit erreicht (% Anfragen)', lim;
  end if;
  if (select count(*) from public.nx_ai_jobs where user_id = uid and status in ('queued','running')) >= 5 then
    raise exception 'Höchstens 5 offene Anfragen gleichzeitig';
  end if;
  insert into public.nx_ai_jobs(user_id, kind, model, input, priority)
  values (uid, p_kind, p_model, p_input, greatest(1, least(coalesce(p_priority, 2), 3))) returning id into jid;
  return jid;
end $$;

create or replace function public.nx_ai_cancel(p_job uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.nx_ai_jobs set status = 'cancelled', finished_at = now(), lease_until = null
   where id = p_job and user_id = public.nx_ai_google_uid() and status in ('queued','running');
end $$;

-- Archiviertes Ergebnis vom Oracle-Tresor zurückholen (läuft als Aufgabe „restore“)
create or replace function public.nx_ai_restore(p_job uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.nx_ai_need_member(); ref text; jid uuid;
begin
  select archive_ref into ref from public.nx_ai_jobs where id = p_job and user_id = uid and archived_at is not null;
  if ref is null then raise exception 'Kein archivierter Eintrag'; end if;
  insert into public.nx_ai_jobs(user_id, kind, input, priority)
  values (uid, 'restore', jsonb_build_object('job_id', p_job, 'archive_ref', ref), 3) returning id into jid;
  return jid;
end $$;

-- ======================================================================================================
-- Rechenknoten (PCs, Oracle) – nur ausgehend, Token nxw_
-- ======================================================================================================
create or replace function public.nx_ai_worker_hello(p_token text, p_models text[], p_info jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare w public.nx_ai_workers := public.nx_ai_worker_auth(p_token); ms text[];
begin
  select coalesce(array_agg(distinct m), '{}') into ms
    from unnest(coalesce(p_models, '{}')) m where m ~ '^[a-z0-9][a-z0-9._:/-]{0,80}$';
  update public.nx_ai_workers set models = ms[1:100], last_seen = now(),
    info = case when jsonb_typeof(p_info) = 'object' and octet_length(p_info::text) <= 4000 then p_info else '{}'::jsonb end
   where id = w.id;
  return jsonb_build_object('worker_id', w.id, 'name', w.name, 'role', w.role, 'kinds', w.kinds,
    'max_parallel', w.max_parallel, 'poll_idle_s', 10, 'poll_busy_s', 2, 'lease_s', 300);
end $$;

-- Eine passende Aufgabe übernehmen (atomar, SKIP LOCKED). Gibt null zurück, wenn nichts ansteht.
create or replace function public.nx_ai_worker_claim(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare w public.nx_ai_workers := public.nx_ai_worker_auth(p_token); j public.nx_ai_jobs; busy int;
begin
  perform public.nx_ai_requeue_expired();
  perform 1 from public.nx_ai_workers where id = w.id for update;   -- max_parallel exakt einhalten
  select count(*) into busy from public.nx_ai_jobs where worker_id = w.id and status = 'running';
  if busy >= w.max_parallel then return null; end if;
  select * into j from public.nx_ai_jobs q
   where q.status = 'queued'
     and q.kind = any(case when 'archive' = any(w.kinds) then w.kinds || '{restore}'::text[] else w.kinds end)
     and (q.kind = 'restore' or q.model = any(w.models))
     and not exists (select 1 from public.nx_ai_members m where m.user_id = q.user_id and m.blocked_at is not null)
   order by q.priority desc, q.created_at
   for update skip locked limit 1;
  if j.id is null then return null; end if;
  update public.nx_ai_jobs set status = 'running', worker_id = w.id, attempts = attempts + 1,
         claimed_at = now(), lease_until = now() + interval '300 seconds'
   where id = j.id;
  return jsonb_build_object('id', j.id, 'kind', j.kind, 'model', j.model, 'input', j.input,
    'user_id', case when j.kind = 'restore' then j.user_id end, 'attempt', j.attempts + 1);
end $$;

-- Lebenszeichen während der Arbeit: verlängert die Lease, optional Zwischenstand (Streaming, max. 64 KB)
create or replace function public.nx_ai_worker_progress(p_token text, p_job uuid, p_partial text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare w public.nx_ai_workers := public.nx_ai_worker_auth(p_token); ok boolean;
begin
  update public.nx_ai_jobs set lease_until = now() + interval '300 seconds',
         partial = coalesce(left(p_partial, 65536), partial)
   where id = p_job and worker_id = w.id and status = 'running'
  returning true into ok;
  return coalesce(ok, false);   -- false = abgebrochen oder abgegeben → Knoten soll aufhören
end $$;

create or replace function public.nx_ai_worker_finish(p_token text, p_job uuid, p_ok boolean, p_result jsonb, p_error text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare w public.nx_ai_workers := public.nx_ai_worker_auth(p_token); ok boolean;
begin
  if p_result is not null and (jsonb_typeof(p_result) <> 'object' or octet_length(p_result::text) > 262144) then
    p_ok := false; p_result := null; p_error := 'Ergebnis größer als 256 KB';
  end if;
  update public.nx_ai_jobs set status = case when p_ok then 'done' else 'failed' end,
         result = case when p_ok then p_result end, error = case when p_ok then null else left(coalesce(p_error, 'Fehler'), 500) end,
         partial = null, finished_at = now(), lease_until = null,
         -- restore-Aufgaben archivieren sich nicht erneut
         archived_at = case when kind = 'restore' then now() end
   where id = p_job and worker_id = w.id and status = 'running'
  returning true into ok;
  return coalesce(ok, false);
end $$;

-- Oracle-Tresor: fertige Aufgaben abholen (nur Knoten mit Art „archive“)
create or replace function public.nx_ai_worker_archive_pull(p_token text, p_limit int default 20)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare w public.nx_ai_workers := public.nx_ai_worker_auth(p_token);
begin
  if not 'archive' = any(w.kinds) then raise exception 'Dieser Knoten darf nicht archivieren'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'user_id', user_id, 'kind', kind, 'model', model,
      'input', input, 'status', status, 'result', result, 'error', error, 'created_at', created_at, 'finished_at', finished_at))
    from (select * from public.nx_ai_jobs where archived_at is null and status in ('done','failed') and kind <> 'restore'
           order by finished_at limit greatest(1, least(coalesce(p_limit, 20), 100))) s), '[]'::jsonb);
end $$;

-- Oracle bestätigt die sichere Ablage → Inhalt wird hier gelöscht, nur Metadaten bleiben
create or replace function public.nx_ai_worker_archive_ack(p_token text, p_items jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare w public.nx_ai_workers := public.nx_ai_worker_auth(p_token); n int;
begin
  if not 'archive' = any(w.kinds) then raise exception 'Dieser Knoten darf nicht archivieren'; end if;
  if jsonb_typeof(p_items) <> 'array' then raise exception 'Liste erwartet'; end if;
  update public.nx_ai_jobs j set archived_at = now(), archive_ref = left(i->>'ref', 200), input = null, result = null
    from jsonb_array_elements(p_items) i
   where j.id = (i->>'id')::uuid and j.archived_at is null and j.status in ('done','failed') and coalesce(i->>'ref', '') <> '';
  get diagnostics n = row_count;
  return n;
end $$;

-- ======================================================================================================
-- Admin (Nexus › KI-Netz)
-- ======================================================================================================
create or replace function public.nx_ai_admin_invite_create(p_label text default null, p_days int default 14)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.nx_ai_need_admin(); k text := public.nx_ai_new_secret('nxz_'); iid uuid;
begin
  if (select count(*) from public.nx_ai_invites where created_by = uid and created_at > now() - interval '1 day') >= 100 then
    raise exception 'Höchstens 100 Schlüssel pro Tag';
  end if;
  insert into public.nx_ai_invites(prefix, code_hash, label, created_by, expires_at)
  values (left(k, 10), public.nx_ai_hash(k), nullif(left(trim(coalesce(p_label, '')), 120), ''), uid,
          now() + make_interval(days => greatest(1, least(coalesce(p_days, 14), 90))))
  returning id into iid;
  return jsonb_build_object('id', iid, 'code', k, 'prefix', left(k, 10));
end $$;

create or replace function public.nx_ai_admin_invite_revoke(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.nx_ai_need_admin();
  update public.nx_ai_invites set revoked_at = now() where id = p_id and revoked_at is null and redeemed_by is null;
end $$;

create or replace function public.nx_ai_admin_member_set(p_user uuid, p_blocked boolean default null, p_daily_limit int default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.nx_ai_need_admin();
  update public.nx_ai_members set
    blocked_at = case when p_blocked is null then blocked_at when p_blocked then coalesce(blocked_at, now()) end,
    daily_limit = coalesce(greatest(0, least(p_daily_limit, 100000)), daily_limit)
   where user_id = p_user;
  if p_blocked then
    update public.nx_ai_jobs set status = 'cancelled', finished_at = now(), lease_until = null
     where user_id = p_user and status in ('queued','running');
  end if;
end $$;

create or replace function public.nx_ai_admin_member_remove(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.nx_ai_need_admin();
  update public.nx_ai_jobs set status = 'cancelled', finished_at = now() where user_id = p_user and status in ('queued','running');
  delete from public.nx_ai_members where user_id = p_user;
end $$;

create or replace function public.nx_ai_admin_worker_create(p_name text, p_role text default 'pc', p_kinds text[] default '{chat,generate,embed}', p_max_parallel int default 1)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.nx_ai_need_admin(); t text := public.nx_ai_new_secret('nxw_'); wid uuid;
begin
  if char_length(trim(coalesce(p_name, ''))) = 0 then raise exception 'Name fehlt'; end if;
  if p_role not in ('pc','oracle') then raise exception 'Rolle ungültig'; end if;
  if coalesce(array_length(p_kinds, 1), 0) = 0 or not p_kinds <@ array['chat','generate','embed','archive'] then
    raise exception 'Aufgabenarten ungültig';
  end if;
  if (select count(*) from public.nx_ai_workers where revoked_at is null) >= 50 then raise exception 'Höchstens 50 Rechenknoten'; end if;
  insert into public.nx_ai_workers(name, role, prefix, token_hash, kinds, max_parallel, created_by)
  values (left(trim(p_name), 80), p_role, left(t, 10), public.nx_ai_hash(t), p_kinds, greatest(1, least(coalesce(p_max_parallel, 1), 8)), uid)
  returning id into wid;
  return jsonb_build_object('id', wid, 'token', t, 'prefix', left(t, 10));
end $$;

create or replace function public.nx_ai_admin_worker_revoke(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.nx_ai_need_admin();
  update public.nx_ai_workers set revoked_at = now() where id = p_id and revoked_at is null;
  update public.nx_ai_jobs set status = 'queued', worker_id = null, lease_until = null, partial = null
   where worker_id = p_id and status = 'running';
end $$;

create or replace function public.nx_ai_admin_job_cancel(p_job uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.nx_ai_need_admin();
  update public.nx_ai_jobs set status = 'cancelled', finished_at = now(), lease_until = null
   where id = p_job and status in ('queued','running');
end $$;

create or replace function public.nx_ai_admin_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.nx_ai_need_admin();
  return jsonb_build_object(
    'invites', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'prefix', i.prefix, 'label', i.label, 'created_at', i.created_at,
        'expires_at', i.expires_at, 'redeemed_at', i.redeemed_at, 'redeemed_by_email', u.email, 'revoked_at', i.revoked_at) order by i.created_at desc)
      from (select * from public.nx_ai_invites order by created_at desc limit 200) i left join auth.users u on u.id = i.redeemed_by), '[]'::jsonb),
    'members', coalesce((select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'email', u.email, 'joined_at', m.joined_at,
        'daily_limit', m.daily_limit, 'blocked', m.blocked_at is not null,
        'used_today', (select count(*) from public.nx_ai_jobs j where j.user_id = m.user_id and j.kind <> 'restore' and j.created_at > now() - interval '1 day'))
        order by m.joined_at desc)
      from public.nx_ai_members m join auth.users u on u.id = m.user_id), '[]'::jsonb),
    'workers', coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'role', w.role, 'prefix', w.prefix, 'kinds', w.kinds,
        'max_parallel', w.max_parallel, 'models', w.models, 'info', w.info, 'last_seen', w.last_seen,
        'online', w.last_seen > now() - interval '2 minutes',
        'running', (select count(*) from public.nx_ai_jobs j where j.worker_id = w.id and j.status = 'running')) order by w.created_at)
      from public.nx_ai_workers w where w.revoked_at is null), '[]'::jsonb),
    'queue', jsonb_build_object(
      'queued', (select count(*) from public.nx_ai_jobs where status = 'queued'),
      'running', (select count(*) from public.nx_ai_jobs where status = 'running'),
      'done_24h', (select count(*) from public.nx_ai_jobs where status = 'done' and finished_at > now() - interval '1 day'),
      'failed_24h', (select count(*) from public.nx_ai_jobs where status = 'failed' and finished_at > now() - interval '1 day'),
      'waiting_archive', (select count(*) from public.nx_ai_jobs where archived_at is null and status in ('done','failed') and kind <> 'restore')),
    'recent', coalesce((select jsonb_agg(jsonb_build_object('id', j.id, 'kind', j.kind, 'model', j.model, 'status', j.status,
        'email', u.email, 'worker', w.name, 'created_at', j.created_at, 'finished_at', j.finished_at, 'error', j.error) order by j.created_at desc)
      from (select * from public.nx_ai_jobs order by created_at desc limit 30) j
      join auth.users u on u.id = j.user_id left join public.nx_ai_workers w on w.id = j.worker_id), '[]'::jsonb));
end $$;

-- ======================================================================================================
-- Agenten-Schlüssel nxg_ (Claude hier + Claude-Code-Sitzung): eine App der App-Zentrale lesen und steuern
-- Rechte: read = Status, Kennzahlen, Logs, Daten, Befehlsverlauf · command = Befehle aus dem Manifest der App
-- Kein Löschen, keine Schlüssel, keine Shell. Läuft ab (max. 90 Tage), sofort widerrufbar.
-- ======================================================================================================
create or replace function public.nx_ai_agent_key_create(p_app uuid, p_label text, p_scopes text[] default '{read,command}', p_days int default 30)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.nx_ai_google_uid(); k text := public.nx_ai_new_secret('nxg_'); kid uuid;
begin
  if not public.nx_app_mine(p_app) then raise exception 'nicht erlaubt'; end if;
  if coalesce(array_length(p_scopes, 1), 0) = 0 or not p_scopes <@ array['read','command'] then raise exception 'Ungültige Rechte'; end if;
  if char_length(trim(coalesce(p_label, ''))) = 0 then raise exception 'Bezeichnung fehlt'; end if;
  if (select count(*) from public.nx_ai_agent_keys where owner_id = uid and revoked_at is null and expires_at > now()) >= 20 then
    raise exception 'Höchstens 20 aktive Agenten-Schlüssel';
  end if;
  insert into public.nx_ai_agent_keys(owner_id, app_id, label, prefix, key_hash, scopes, expires_at)
  values (uid, p_app, left(trim(p_label), 80), left(k, 10), public.nx_ai_hash(k), p_scopes,
          now() + make_interval(days => greatest(1, least(coalesce(p_days, 30), 90))))
  returning id into kid;
  return jsonb_build_object('id', kid, 'key', k, 'prefix', left(k, 10));
end $$;

create or replace function public.nx_ai_agent_key_revoke(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.nx_ai_agent_keys set revoked_at = now() where id = p_id and owner_id = public.nx_ai_google_uid() and revoked_at is null;
end $$;

create or replace function public.nx_ai_agent_keys_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := public.nx_ai_google_uid();
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'label', k.label, 'prefix', k.prefix, 'app_id', k.app_id, 'app', a.name,
      'scopes', k.scopes, 'created_at', k.created_at, 'expires_at', k.expires_at, 'last_used_at', k.last_used_at, 'revoked_at', k.revoked_at)
      order by k.created_at desc)
    from public.nx_ai_agent_keys k join public.nx_apps a on a.id = k.app_id where k.owner_id = uid), '[]'::jsonb);
end $$;

create or replace function public.nx_ai_agent_auth(p_key text, p_scope text) returns public.nx_ai_agent_keys
language plpgsql security definer set search_path = '' as $$
declare k public.nx_ai_agent_keys;
begin
  if p_key is null or p_key !~ '^nxg_[0-9a-f]{48}$' then raise exception 'Agenten-Schlüssel ungültig'; end if;
  select * into k from public.nx_ai_agent_keys where key_hash = public.nx_ai_hash(p_key);
  if k.id is null or k.revoked_at is not null or k.expires_at < now() then raise exception 'Agenten-Schlüssel ungültig, abgelaufen oder widerrufen'; end if;
  if not p_scope = any(k.scopes) then raise exception 'Dem Schlüssel fehlt das Recht „%“', p_scope; end if;
  if k.last_used_at is null or k.last_used_at < now() - interval '60 seconds' then
    update public.nx_ai_agent_keys set last_used_at = now() where id = k.id;
  end if;
  return k;
end $$;

-- Lesen: Status, Manifest, Kennzahlen, letzte Logs, Daten, letzte Befehle der gebundenen App
create or replace function public.nx_ai_agent_app(p_key text, p_logs int default 50) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k public.nx_ai_agent_keys := public.nx_ai_agent_auth(p_key, 'read'); a public.nx_apps;
begin
  select * into a from public.nx_apps where id = k.app_id;
  return jsonb_build_object(
    'app', jsonb_build_object('id', a.id, 'name', a.name, 'status', a.status, 'status_text', a.status_text, 'version', a.version,
      'platform', a.platform, 'host', a.host, 'last_seen', a.last_seen, 'capabilities', a.capabilities, 'metrics', a.metrics, 'processes', a.processes),
    'scopes', k.scopes, 'key_expires_at', k.expires_at,
    'logs', coalesce((select jsonb_agg(jsonb_build_object('at', l.at, 'level', l.level, 'source', l.source, 'message', l.message) order by l.at desc)
      from (select * from public.nx_app_logs where app_id = a.id order by at desc limit greatest(1, least(coalesce(p_logs, 50), 200))) l), '[]'::jsonb),
    'data', coalesce((select jsonb_object_agg(d.key, d.value) from public.nx_app_data d where d.app_id = a.id), '{}'::jsonb),
    'commands', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'action', c.action, 'status', c.status, 'message', c.message,
        'result', c.result, 'created_at', c.created_at, 'done_at', c.done_at) order by c.created_at desc)
      from (select * from public.nx_app_commands where app_id = a.id order by created_at desc limit 20) c), '[]'::jsonb));
end $$;

-- Steuern: nur „ping“ und Befehle aus dem Manifest der App (gleiche Regeln wie nx_app_command)
create or replace function public.nx_ai_agent_command(p_key text, p_action text, p_params jsonb default '{}'::jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare k public.nx_ai_agent_keys := public.nx_ai_agent_auth(p_key, 'command'); caps jsonb; cid uuid;
begin
  select capabilities into caps from public.nx_apps where id = k.app_id;
  if p_action is null or (p_action <> 'ping' and not exists (
      select 1 from jsonb_array_elements(coalesce(caps->'commands', '[]'::jsonb)) c where c->>'name' = p_action)) then
    raise exception 'Die App kennt den Befehl „%“ nicht', p_action;
  end if;
  if jsonb_typeof(coalesce(p_params, '{}'::jsonb)) <> 'object' or octet_length(coalesce(p_params, '{}'::jsonb)::text) > 20000 then
    raise exception 'Parameter ungültig';
  end if;
  if (select count(*) from public.nx_app_commands where app_id = k.app_id and status = 'offen') >= 50 then raise exception 'Zu viele offene Befehle'; end if;
  if (select count(*) from public.nx_app_commands where app_id = k.app_id and created_at > now() - interval '1 minute') >= 20 then
    raise exception 'Zu viele Befehle pro Minute';
  end if;
  insert into public.nx_app_commands(app_id, owner_id, action, params, message)
  values (k.app_id, k.owner_id, p_action, coalesce(p_params, '{}'::jsonb), left('Agent: ' || k.label, 500))
  returning id into cid;
  return cid;
end $$;

-- ======================================================================================================
-- Rechte auf Funktionen
-- ======================================================================================================
do $$ declare f text; begin
  -- intern: niemand von außen
  foreach f in array array['nx_ai_hash(text)','nx_ai_new_secret(text)','nx_ai_google_uid()','nx_ai_need_admin()','nx_ai_need_member()',
    'nx_ai_worker_auth(text)','nx_ai_requeue_expired()','nx_ai_agent_auth(text,text)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  -- angemeldete Personen (Google)
  foreach f in array array['nx_ai_me()','nx_ai_redeem(text)','nx_ai_models()','nx_ai_submit(text,text,jsonb,integer)','nx_ai_cancel(uuid)',
    'nx_ai_restore(uuid)','nx_ai_admin_invite_create(text,integer)','nx_ai_admin_invite_revoke(uuid)',
    'nx_ai_admin_member_set(uuid,boolean,integer)','nx_ai_admin_member_remove(uuid)',
    'nx_ai_admin_worker_create(text,text,text[],integer)','nx_ai_admin_worker_revoke(uuid)','nx_ai_admin_job_cancel(uuid)',
    'nx_ai_admin_overview()','nx_ai_agent_key_create(uuid,text,text[],integer)','nx_ai_agent_key_revoke(uuid)','nx_ai_agent_keys_list()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  -- Rechenknoten und Agenten: ohne Konto, aber nur mit gültigem Token
  foreach f in array array['nx_ai_worker_hello(text,text[],jsonb)','nx_ai_worker_claim(text)','nx_ai_worker_progress(text,uuid,text)',
    'nx_ai_worker_finish(text,uuid,boolean,jsonb,text)','nx_ai_worker_archive_pull(text,integer)','nx_ai_worker_archive_ack(text,jsonb)',
    'nx_ai_agent_app(text,integer)','nx_ai_agent_command(text,text,jsonb)'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
end $$;

-- ======================================================================================================
-- Pflege (alle 5 Minuten): Leases, Aufräumen, Datensparsamkeit
-- ======================================================================================================
create or replace function public.nx_ai_maintain() returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.nx_ai_requeue_expired();
  -- Ohne Rechenknoten verfallen Aufgaben nach 24 h
  update public.nx_ai_jobs set status = 'failed', error = 'Kein passender Rechenknoten innerhalb von 24 h', finished_at = now()
   where status = 'queued' and created_at < now() - interval '24 hours';
  -- Inhalte nie länger als 7 Tage in Supabase (auch wenn der Tresor ausfällt); restore-Ergebnisse nach 1 h
  update public.nx_ai_jobs set input = null, result = null, partial = null
   where (finished_at < now() - interval '7 days' and (input is not null or result is not null))
      or (kind = 'restore' and finished_at < now() - interval '1 hour' and result is not null);
  delete from public.nx_ai_jobs where coalesce(finished_at, created_at) < now() - interval '90 days';
  delete from public.nx_ai_redeem_attempts where at < now() - interval '1 day';
  delete from public.nx_ai_invites where redeemed_by is null and expires_at < now() - interval '30 days';
end $$;
revoke all on function public.nx_ai_maintain() from public, anon, authenticated;

select cron.unschedule('nx_ai_5m') where exists (select 1 from cron.job where jobname = 'nx_ai_5m');
select cron.schedule('nx_ai_5m', '*/5 * * * *', 'select public.nx_ai_maintain()');
