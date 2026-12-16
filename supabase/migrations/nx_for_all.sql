-- JOPML Nexus – „Alle Funktionen für alle“: Schule, Dateien und Marketing-Links bekommen eigene Nutzer-Tabellen.
-- Muster wie bei Aufgaben/Events: Admin-Daten bleiben unverändert in cc_*, jeder Nutzer hat seine eigenen Zeilen in nx_*
-- (owner_id = auth.uid(), RLS, Schutz-Trigger mit Tarif-Grenzen + Flutschutz aus nx_plans.sql).
-- Bewusst NICHT owner_id in cc_*: rund 40 Admin-Funktionen (Dashboard, Suche, Sync, Export, KI-Link) lesen cc_* ohne
-- Besitzerfilter – Nutzerzeilen dort würden in jrns Admin-Ansichten auftauchen.
-- Mehrfach ausführbar. Braucht nx_plans.sql (nx_flood, nx_check_limit) und nx_projects/nx_events.

-- ---------- Schule: Lernseiten-Links ----------
create table if not exists public.nx_school_links (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid(),
  fach text not null check (char_length(fach) between 1 and 80),
  thema text not null check (char_length(thema) between 1 and 200),
  halbjahr text check (char_length(halbjahr) <= 20),
  klasse text check (char_length(klasse) <= 20),
  url text not null check (char_length(url) <= 500 and url ~* '^https://([a-z0-9-]+\.)*(claude\.ai|claude\.site)/'),
  beschreibung text check (char_length(beschreibung) <= 600),
  klausur date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists nx_school_links_owner on public.nx_school_links(owner_id, updated_at desc);

-- ---------- Dateien: privater Speicher pro Nutzer (Bucket cc-files, Ordner u/<uid>/) ----------
create table if not exists public.nx_files (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid(),
  project_id uuid references public.nx_projects(id) on delete set null,
  file_name text not null check (char_length(file_name) between 1 and 200),
  category text not null default 'sonstiges' check (category in ('code','doku','konfiguration','daten','design','medien','paket','sonstiges')),
  mime text check (char_length(mime) <= 120),
  file_size bigint not null check (file_size between 0 and 52428800),
  storage_path text not null unique,
  note text not null default '' check (char_length(note) <= 500),
  uploaded_at timestamptz not null default now()
);
create index if not exists nx_files_owner on public.nx_files(owner_id, uploaded_at desc);

-- ---------- Marketing-Links: Kurzlinks mit Klickzählung ----------
create table if not exists public.nx_links (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{3,40}$'),
  target text not null check (char_length(target) <= 1000 and target ~* '^https?://[^\s]+$'),
  label text check (char_length(label) <= 120),
  channel text not null default 'sonstiges' check (char_length(channel) <= 30),
  event_id uuid references public.nx_events(id) on delete set null,
  clicks int not null default 0,
  last_click timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists nx_links_owner on public.nx_links(owner_id, created_at desc);
create table if not exists public.nx_link_hits (
  id bigint generated always as identity primary key,
  link_id uuid not null references public.nx_links(id) on delete cascade,
  ts timestamptz not null default now(),
  device text, ref text
);
create index if not exists nx_link_hits_link on public.nx_link_hits(link_id, ts desc);

-- ---------- Rechte: nur eigene Zeilen ----------
alter table public.nx_school_links enable row level security;
alter table public.nx_files enable row level security;
alter table public.nx_links enable row level security;
alter table public.nx_link_hits enable row level security;
revoke all on public.nx_school_links, public.nx_files, public.nx_links, public.nx_link_hits from anon, authenticated;
grant select, insert, update, delete on public.nx_school_links to authenticated;
grant select, insert, delete on public.nx_files to authenticated;
grant update (project_id, file_name, category, note) on public.nx_files to authenticated;
grant select, insert, delete on public.nx_links to authenticated;
grant update (slug, target, label, channel, event_id) on public.nx_links to authenticated;
grant select on public.nx_link_hits to authenticated;

drop policy if exists nx_school_links_own on public.nx_school_links;
create policy nx_school_links_own on public.nx_school_links for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
drop policy if exists nx_files_own on public.nx_files;
create policy nx_files_own on public.nx_files for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
drop policy if exists nx_links_own on public.nx_links;
create policy nx_links_own on public.nx_links for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
drop policy if exists nx_link_hits_own on public.nx_link_hits;
create policy nx_link_hits_own on public.nx_link_hits for select to authenticated
  using (exists (select 1 from public.nx_links l where l.id = link_id and l.owner_id = (select auth.uid())));

-- ---------- Schutz-Trigger ----------
create or replace function public._nx_school_links_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.owner_id := auth.uid();
  if new.owner_id is null then raise exception 'not_signed_in'; end if;
  if tg_op = 'INSERT' then
    perform public.nx_flood(new.owner_id);
    perform public.nx_check_limit(new.owner_id, 'school', 500, (select count(*) from public.nx_school_links where owner_id = new.owner_id), 'Schulthemen');
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists nx_school_links_guard on public.nx_school_links;
create trigger nx_school_links_guard before insert or update on public.nx_school_links for each row execute function public._nx_school_links_guard();

create or replace function public._nx_files_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); quota bigint;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if tg_op = 'INSERT' then
    new.owner_id := uid;
    if coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then raise exception 'Dateien gibt es nur mit Google-Konto'; end if;
    -- Pfad muss im eigenen Ordner liegen: u/<uid>/<uuid>-<name>
    if new.storage_path !~ ('^u/' || uid::text || '/[0-9a-f-]{36}-[^/]{1,200}$') then raise exception 'Ungültiger Speicherpfad'; end if;
    perform public.nx_flood(uid);
    perform public.nx_check_limit(uid, 'files', 1000, (select count(*) from public.nx_files where owner_id = uid), 'Dateien');
    quota := public.nx_limit(uid, 'storage_mb', 500);
    if quota >= 0 and (select coalesce(sum(file_size), 0) from public.nx_files where owner_id = uid) + new.file_size > quota * 1048576 then
      raise exception 'Speicher voll: höchstens % MB in deinem Tarif', quota;
    end if;
  else
    new.owner_id := old.owner_id; new.storage_path := old.storage_path; new.file_size := old.file_size; new.mime := old.mime; new.uploaded_at := old.uploaded_at;
  end if;
  if new.project_id is not null and not exists (select 1 from public.nx_projects p where p.id = new.project_id and p.owner_id = uid) then raise exception 'Projekt gehört nicht dir'; end if;
  return new;
end $$;
drop trigger if exists nx_files_guard on public.nx_files;
create trigger nx_files_guard before insert or update on public.nx_files for each row execute function public._nx_files_guard();

create or replace function public._nx_links_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  -- Dienste (Klickzählung über cc_link_hit) laufen ohne Nutzer; Nutzer haben ohnehin keine Rechte auf clicks/last_click
  if uid is null and tg_op = 'UPDATE' and coalesce(auth.jwt() ->> 'role', '') = 'service_role' then return new; end if;
  if uid is null then raise exception 'not_signed_in'; end if;
  new.slug := lower(new.slug);
  if tg_op = 'INSERT' then
    new.owner_id := uid; new.clicks := 0; new.last_click := null;
    if coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then raise exception 'Kurzlinks gibt es nur mit Google-Konto'; end if;
    perform public.nx_flood(uid);
    perform public.nx_check_limit(uid, 'links', 50, (select count(*) from public.nx_links where owner_id = uid), 'Kurzlinks');
  else
    new.owner_id := old.owner_id; new.clicks := old.clicks; new.last_click := old.last_click; new.created_at := old.created_at;
  end if;
  -- Kurzname gilt für alle gleich (auch gegen die Admin-Links in cc_links)
  if exists (select 1 from public.cc_links c where c.slug = new.slug) then raise exception 'Diesen Kurznamen gibt es schon.'; end if;
  if new.event_id is not null and not exists (select 1 from public.nx_events e where e.id = new.event_id and e.owner_id = uid) then raise exception 'Event gehört nicht dir'; end if;
  return new;
end $$;
drop trigger if exists nx_links_guard on public.nx_links;
create trigger nx_links_guard before insert or update on public.nx_links for each row execute function public._nx_links_guard();

-- ---------- Klickstatistik der eigenen Links (wie cc_links_stats, nur eigene Zeilen) ----------
create or replace function public.nx_links_stats(p_days int default 30) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid(); d int := greatest(1, least(coalesce(p_days, 30), 90));
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  return jsonb_build_object(
    'links', (select coalesce(jsonb_agg(to_jsonb(l) - 'owner_id' || jsonb_build_object('recent', (select count(*) from public.nx_link_hits h where h.link_id = l.id and h.ts > now() - make_interval(days => d))) order by l.created_at desc), '[]'::jsonb)
              from public.nx_links l where l.owner_id = uid),
    'channels', (select coalesce(jsonb_agg(jsonb_build_object('channel', c.channel, 'clicks', c.n) order by c.n desc), '[]'::jsonb)
      from (select l.channel, count(h.id) n from public.nx_links l left join public.nx_link_hits h on h.link_id = l.id and h.ts > now() - make_interval(days => d) where l.owner_id = uid group by 1) c),
    'daily', (select coalesce(jsonb_agg(jsonb_build_object('d', g.d::date, 'n',
        (select count(*) from public.nx_link_hits h join public.nx_links l on l.id = h.link_id where l.owner_id = uid and (h.ts at time zone 'Europe/Berlin')::date = g.d::date)) order by g.d), '[]'::jsonb)
      from generate_series((now() at time zone 'Europe/Berlin')::date - (d - 1), (now() at time zone 'Europe/Berlin')::date, interval '1 day') g(d)));
end $$;
revoke all on function public.nx_links_stats(int) from public, anon;
grant execute on function public.nx_links_stats(int) to authenticated;

-- Kurzlink-Weiterleitung (nx-hub /l/<slug>, nur Dienstschlüssel): erst Admin-Links, dann Nutzer-Links
create or replace function public.cc_link_hit(p_slug text, p_device text, p_ref text) returns text
language plpgsql security definer set search_path = '' as $$
declare l public.cc_links; n public.nx_links;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then raise exception 'forbidden'; end if;
  update public.cc_links set clicks = clicks + 1, last_click = now() where slug = lower(p_slug) returning * into l;
  if l.id is not null then
    insert into public.cc_link_hits(link_id, device, ref) values (l.id, left(p_device, 20), left(p_ref, 120));
    return l.target;
  end if;
  update public.nx_links set clicks = clicks + 1, last_click = now() where slug = lower(p_slug) returning * into n;
  if n.id is null then return null; end if;
  insert into public.nx_link_hits(link_id, device, ref) values (n.id, left(p_device, 20), left(p_ref, 120));
  return n.target;
end $$;

-- ---------- Eigener KI-Verbrauch (Seite „Verbrauch“ für alle) ----------
create or replace function public.nx_my_ai_usage(p_days int default 30) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when auth.uid() is null then null else jsonb_build_object(
    'days', (select coalesce(jsonb_agg(jsonb_build_object('day', g.d::date, 'requests', coalesce(u.requests, 0), 'tokens', coalesce(u.tokens, 0)) order by g.d), '[]'::jsonb)
             from generate_series(current_date - (greatest(1, least(coalesce(p_days, 30), 366)) - 1), current_date, interval '1 day') g(d)
             left join public.nx_ai_usage u on u.owner_id = auth.uid() and u.day = g.d::date),
    'limit', public.nx_limit(auth.uid(), 'ai_requests', -2)) end
$$;
revoke all on function public.nx_my_ai_usage(int) from public, anon;
grant execute on function public.nx_my_ai_usage(int) to authenticated;

-- ---------- Speicher: jeder Nutzer nur in seinem Ordner u/<uid>/ (Admin-Regeln bleiben unverändert) ----------
do $$ begin
  if to_regclass('storage.objects') is not null then
    execute 'drop policy if exists nx_user_files_select on storage.objects';
    execute 'drop policy if exists nx_user_files_insert on storage.objects';
    execute 'drop policy if exists nx_user_files_delete on storage.objects';
    execute $p$create policy nx_user_files_select on storage.objects for select to authenticated
      using (bucket_id = 'cc-files' and (storage.foldername(name))[1] = 'u' and (storage.foldername(name))[2] = (select auth.uid())::text)$p$;
    execute $p$create policy nx_user_files_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'cc-files' and (storage.foldername(name))[1] = 'u' and (storage.foldername(name))[2] = (select auth.uid())::text
        and not coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false))$p$;
    execute $p$create policy nx_user_files_delete on storage.objects for delete to authenticated
      using (bucket_id = 'cc-files' and (storage.foldername(name))[1] = 'u' and (storage.foldername(name))[2] = (select auth.uid())::text)$p$;
  end if;
end $$;

-- ---------- Tarif-Grenzen: neue Schlüssel erlauben und anzeigen ----------
create or replace function public.nx_admin_plan_save(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare k text; v jsonb; allowed text[] := array['tasks','events','event_items','sites','drawings','ki_links','writes_per_min','ai_requests','school','files','storage_mb','links'];
begin
  if not public.cc_is_admin() then raise exception 'Nur für Admins'; end if;
  for k, v in select * from jsonb_each(coalesce(p->'limits', '{}')) loop
    if not k = any(allowed) then raise exception 'Unbekannte Grenze: %', k; end if;
    if jsonb_typeof(v) <> 'number' or (v::text)::numeric <> trunc((v::text)::numeric) or (v::text)::numeric < -1 or (v::text)::numeric > 10000000 then
      raise exception 'Grenze % muss eine ganze Zahl ≥ -1 sein (-1 = unbegrenzt)', k; end if;
  end loop;
  if coalesce((p->>'is_default')::boolean, false) then update public.nx_plans set is_default = false where is_default and key <> p->>'key'; end if;
  insert into public.nx_plans(key, name, description, price_note, limits, is_default, public, sort, updated_at)
  values (p->>'key', p->>'name', coalesce(p->>'description', ''), nullif(p->>'price_note', ''), coalesce(p->'limits', '{}'),
          coalesce((p->>'is_default')::boolean, false), coalesce((p->>'public')::boolean, true), coalesce((p->>'sort')::int, 0), now())
  on conflict (key) do update set name = excluded.name, description = excluded.description, price_note = excluded.price_note,
    limits = excluded.limits, is_default = excluded.is_default, public = excluded.public, sort = excluded.sort, updated_at = now();
  if not exists (select 1 from public.nx_plans where is_default) then raise exception 'Ein Tarif muss Standard sein'; end if;
end $$;
revoke all on function public.nx_admin_plan_save(jsonb) from public, anon;
grant execute on function public.nx_admin_plan_save(jsonb) to authenticated;

-- ---------- „Alle meine Daten löschen“ deckt die neuen Bereiche mit ab ----------
create or replace function public.nx_delete_my_data() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  delete from public.cc_shares where owner_id = auth.uid();
  delete from public.nx_links where owner_id = auth.uid();
  delete from public.nx_school_links where owner_id = auth.uid();
  delete from public.nx_files where owner_id = auth.uid();   -- Dateien im Speicher löscht die App vorher selbst
  delete from public.nx_events where owner_id = auth.uid();
  delete from public.nx_tasks where owner_id = auth.uid();
  delete from public.cc_connections where owner_id = auth.uid();
  delete from public.nx_projects where owner_id = auth.uid();
  delete from public.nx_ai_usage where owner_id = auth.uid();
  delete from public.nx_ai_memory where owner_id = auth.uid();
  delete from public.cc_web_sites where owner_id = auth.uid() and source <> 'cc';
  delete from public.nx_gradebook where owner_id = auth.uid();
end $$;
revoke all on function public.nx_delete_my_data() from public, anon;
grant execute on function public.nx_delete_my_data() to authenticated;
