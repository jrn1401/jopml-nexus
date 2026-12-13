-- Nexus Drawing Studio: Zeichnungen, Versionen, Freigaben, eigene Bibliothek, Zugangsschlüssel (Desktop/Claude-MCP).
-- Grundsätze:
--   * Jede Zeichnung gehört genau einer Person (owner_id). Ohne ausdrückliche Freigabe sieht sie niemand sonst.
--   * Speichern läuft über nx_draw_save mit Revisionsprüfung: ein älterer Stand überschreibt nie einen neueren.
--     Bei Konflikt liefert die Funktion den Serverstand zurück, die App führt Element für Element zusammen.
--   * Zugangsschlüssel (nxd_…) werden nur als SHA-256-Hash gespeichert, sind widerrufbar, laufen ab und
--     tragen Rechte (read / write). Schreibrechte erlauben nur Anlegen und Ändern, niemals Löschen.
-- Einspielen: Supabase › SQL Editor (Projekt „jopml“). Mehrfach ausführbar.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------- Tabellen
create table if not exists public.nx_drawings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null default 'Unbenannte Zeichnung' check (char_length(title) between 1 and 200),
  project_id uuid,
  project_name text check (project_name is null or char_length(project_name) <= 200),
  favorite boolean not null default false,
  tags text[] not null default '{}' check (cardinality(tags) <= 30),
  content jsonb not null default '{}'::jsonb check (pg_column_size(content) <= 12582912),
  thumb text check (thumb is null or (char_length(thumb) <= 300000 and thumb like 'data:image/%')),
  element_count integer not null default 0 check (element_count >= 0),
  rev integer not null default 1,
  share_token text unique check (share_token is null or share_token ~ '^[0-9a-f]{32}$'),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
create index if not exists nx_drawings_owner_idx on public.nx_drawings (owner_id, updated_at desc);
create index if not exists nx_drawings_project_idx on public.nx_drawings (project_id) where project_id is not null;

create table if not exists public.nx_drawing_shares (
  drawing_id uuid not null references public.nx_drawings(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'view' check (role in ('view', 'edit')),
  created_at timestamptz not null default now(),
  primary key (drawing_id, user_id)
);
create index if not exists nx_drawing_shares_user_idx on public.nx_drawing_shares (user_id);

create table if not exists public.nx_drawing_versions (
  id bigint generated always as identity primary key,
  drawing_id uuid not null references public.nx_drawings(id) on delete cascade,
  rev integer not null,
  title text not null,
  content jsonb not null,
  reason text not null default 'auto' check (reason in ('auto', 'manual', 'conflict', 'restore', 'api')),
  element_count integer not null default 0,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists nx_drawing_versions_doc_idx on public.nx_drawing_versions (drawing_id, created_at desc);

create table if not exists public.nx_draw_library (
  owner_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array' and pg_column_size(items) <= 5242880),
  updated_at timestamptz not null default now()
);

create table if not exists public.nx_draw_tokens (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  token_hash text not null unique,
  prefix text not null,
  scopes text[] not null default '{read}' check (scopes <@ array['read', 'write']::text[] and cardinality(scopes) >= 1),
  expires_at timestamptz not null default now() + interval '90 days',
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists nx_draw_tokens_owner_idx on public.nx_draw_tokens (owner_id);

-- ---------------------------------------------------------------- Hilfsfunktionen
-- Rolle der angemeldeten Person für eine Zeichnung: owner | edit | view | null
create or replace function public.nx_draw_role(p_id uuid, p_uid uuid default auth.uid())
 returns text language sql stable security definer set search_path to '' as $$
  select case
    when d.owner_id = p_uid then 'owner'
    else (select s.role from public.nx_drawing_shares s where s.drawing_id = d.id and s.user_id = p_uid)
  end
  from public.nx_drawings d where d.id = p_id
$$;
revoke execute on function public.nx_draw_role(uuid, uuid) from public, anon;
grant execute on function public.nx_draw_role(uuid, uuid) to authenticated;

-- Für Policies: umgehen RLS (security definer), damit sich die Policies von Zeichnungen und Freigaben
-- nicht gegenseitig aufrufen (sonst „infinite recursion detected in policy“).
create or replace function public.nx_draw_is_shared(p_id uuid)
 returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.nx_drawing_shares s where s.drawing_id = p_id and s.user_id = auth.uid())
$$;
create or replace function public.nx_draw_is_owner(p_id uuid)
 returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.nx_drawings d where d.id = p_id and d.owner_id = auth.uid())
$$;
revoke execute on function public.nx_draw_is_shared(uuid) from public, anon;
revoke execute on function public.nx_draw_is_owner(uuid) from public, anon;
grant execute on function public.nx_draw_is_shared(uuid) to authenticated;
grant execute on function public.nx_draw_is_owner(uuid) to authenticated;

-- Schutz: owner_id, created_at und share_token lassen sich nicht über normale Updates ändern;
-- rev und updated_at setzt immer der Server.
create or replace function public.nx_drawings_guard()
 returns trigger language plpgsql set search_path to '' as $$
begin
  if tg_op = 'UPDATE' then
    new.owner_id := old.owner_id;
    new.created_at := old.created_at;
    -- share_token nur über nx_draw_set_link (läuft als Funktionseigentümer, nicht als authenticated)
    if current_user in ('authenticated', 'anon') then new.share_token := old.share_token; end if;
    if new.content is distinct from old.content or new.title is distinct from old.title then
      new.rev := old.rev + 1;
    else
      new.rev := old.rev;
    end if;
    new.updated_at := now();
    new.updated_by := coalesce(auth.uid(), new.updated_by);
  else
    new.rev := 1;
    new.created_at := now();
    new.updated_at := now();
    new.share_token := null;
  end if;
  return new;
end $$;
drop trigger if exists nx_drawings_guard on public.nx_drawings;
create trigger nx_drawings_guard before insert or update on public.nx_drawings for each row execute function public.nx_drawings_guard();

-- Höchstens 60 Versionen je Zeichnung (die ältesten automatischen fallen zuerst weg)
create or replace function public.nx_drawing_versions_trim()
 returns trigger language plpgsql security definer set search_path to '' as $$
begin
  delete from public.nx_drawing_versions v
   where v.drawing_id = new.drawing_id
     and v.id in (select id from public.nx_drawing_versions where drawing_id = new.drawing_id
                   order by (reason = 'manual') desc, created_at desc offset 60);
  return null;
end $$;
drop trigger if exists nx_drawing_versions_trim on public.nx_drawing_versions;
create trigger nx_drawing_versions_trim after insert on public.nx_drawing_versions for each row execute function public.nx_drawing_versions_trim();

do $$ begin
  revoke execute on function public.nx_drawings_guard() from public, anon, authenticated;
  revoke execute on function public.nx_drawing_versions_trim() from public, anon, authenticated;
end $$;

-- ---------------------------------------------------------------- Row Level Security
alter table public.nx_drawings enable row level security;
alter table public.nx_drawing_shares enable row level security;
alter table public.nx_drawing_versions enable row level security;
alter table public.nx_draw_library enable row level security;
alter table public.nx_draw_tokens enable row level security;

drop policy if exists nx_drawings_read on public.nx_drawings;
create policy nx_drawings_read on public.nx_drawings for select to authenticated
  using (owner_id = (select auth.uid()) or public.nx_draw_is_shared(id));
drop policy if exists nx_drawings_insert on public.nx_drawings;
create policy nx_drawings_insert on public.nx_drawings for insert to authenticated
  with check (owner_id = (select auth.uid()));
-- Direkte Änderungen nur durch die Eigentümerin (Metadaten wie Favorit, Papierkorb). Inhalte speichert nx_draw_save.
drop policy if exists nx_drawings_update on public.nx_drawings;
create policy nx_drawings_update on public.nx_drawings for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
drop policy if exists nx_drawings_delete on public.nx_drawings;
create policy nx_drawings_delete on public.nx_drawings for delete to authenticated
  using (owner_id = (select auth.uid()));

drop policy if exists nx_drawing_shares_read on public.nx_drawing_shares;
create policy nx_drawing_shares_read on public.nx_drawing_shares for select to authenticated
  using (user_id = (select auth.uid()) or public.nx_draw_is_owner(drawing_id));
drop policy if exists nx_drawing_shares_delete on public.nx_drawing_shares;
create policy nx_drawing_shares_delete on public.nx_drawing_shares for delete to authenticated
  using (user_id = (select auth.uid()) or public.nx_draw_is_owner(drawing_id));
-- Anlegen von Freigaben nur über nx_draw_share (prüft Eigentum und sucht das Konto per E-Mail)

drop policy if exists nx_drawing_versions_read on public.nx_drawing_versions;
create policy nx_drawing_versions_read on public.nx_drawing_versions for select to authenticated
  using (public.nx_draw_role(drawing_id) is not null);

drop policy if exists nx_draw_library_own on public.nx_draw_library;
create policy nx_draw_library_own on public.nx_draw_library for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

drop policy if exists nx_draw_tokens_read on public.nx_draw_tokens;
create policy nx_draw_tokens_read on public.nx_draw_tokens for select to authenticated
  using (owner_id = (select auth.uid()));

-- Supabase vergibt neue Tabellen standardmäßig mit ALL (inkl. TRUNCATE, das RLS nicht prüft) an anon und authenticated.
-- Daher erst alles entziehen und dann nur das Nötige erlauben.
revoke all on public.nx_drawings, public.nx_drawing_shares, public.nx_drawing_versions, public.nx_draw_library, public.nx_draw_tokens from anon, authenticated;
grant select, insert, update, delete on public.nx_drawings to authenticated;
grant select, delete on public.nx_drawing_shares to authenticated;
grant select on public.nx_drawing_versions to authenticated;
grant select, insert, update, delete on public.nx_draw_library to authenticated;
grant select on public.nx_draw_tokens to authenticated;
-- token_hash nie an die App ausliefern
revoke select on public.nx_draw_tokens from authenticated;
grant select (id, owner_id, name, prefix, scopes, expires_at, last_used_at, revoked_at, created_at) on public.nx_draw_tokens to authenticated;

-- ---------------------------------------------------------------- Speichern mit Revisionsprüfung
-- Ergebnis: {ok:true, rev, updated_at} oder {conflict:true, rev, title, content, updated_at}
create or replace function public.nx_draw_save_as(
  p_uid uuid, p_id uuid, p_base_rev integer, p_title text, p_content jsonb, p_thumb text default null,
  p_project_id uuid default null, p_project_name text default null, p_element_count integer default 0,
  p_snapshot text default null, p_force boolean default false)
 returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  d public.nx_drawings;
  role text;
  last_v timestamptz;
begin
  if p_uid is null then raise exception 'Nicht angemeldet.' using errcode = '28000'; end if;
  if p_content is null or jsonb_typeof(p_content) <> 'object' then raise exception 'Ungültiger Inhalt.' using errcode = '22023'; end if;
  if p_snapshot is not null and p_snapshot not in ('auto', 'manual', 'conflict', 'restore', 'api') then raise exception 'Ungültiger Versionsgrund.' using errcode = '22023'; end if;
  select * into d from public.nx_drawings where id = p_id for update;
  if not found then
    insert into public.nx_drawings (id, owner_id, title, content, thumb, project_id, project_name, element_count, updated_by)
    values (p_id, p_uid, left(coalesce(nullif(trim(p_title), ''), 'Unbenannte Zeichnung'), 200), p_content, p_thumb, p_project_id, left(p_project_name, 200), greatest(p_element_count, 0), p_uid)
    returning * into d;
    insert into public.nx_drawing_versions (drawing_id, rev, title, content, reason, element_count, created_by)
    values (d.id, d.rev, d.title, d.content, coalesce(p_snapshot, 'auto'), d.element_count, p_uid);
    return jsonb_build_object('ok', true, 'rev', d.rev, 'updated_at', d.updated_at, 'created', true);
  end if;
  role := case when d.owner_id = p_uid then 'owner' else (select s.role from public.nx_drawing_shares s where s.drawing_id = d.id and s.user_id = p_uid) end;
  if role is null or role = 'view' then raise exception 'Keine Schreibrechte für diese Zeichnung.' using errcode = '42501'; end if;
  if d.deleted_at is not null and role <> 'owner' then raise exception 'Zeichnung liegt im Papierkorb.' using errcode = '42501'; end if;
  if d.rev <> p_base_rev and not p_force then
    return jsonb_build_object('conflict', true, 'rev', d.rev, 'title', d.title, 'content', d.content, 'updated_at', d.updated_at);
  end if;
  if p_force and d.rev <> p_base_rev then
    -- Sicherheitskopie des überschriebenen Standes
    insert into public.nx_drawing_versions (drawing_id, rev, title, content, reason, element_count, created_by)
    values (d.id, d.rev, d.title, d.content, 'conflict', d.element_count, p_uid);
  end if;
  update public.nx_drawings set
    title = left(coalesce(nullif(trim(p_title), ''), d.title), 200), content = p_content,
    thumb = coalesce(p_thumb, d.thumb), element_count = greatest(p_element_count, 0),
    project_id = case when role = 'owner' then p_project_id else d.project_id end,
    project_name = case when role = 'owner' then left(p_project_name, 200) else d.project_name end,
    updated_by = p_uid
  where id = p_id returning * into d;
  select max(created_at) into last_v from public.nx_drawing_versions where drawing_id = d.id;
  if p_snapshot in ('manual', 'restore', 'api', 'conflict') or last_v is null or last_v < now() - interval '10 minutes' then
    insert into public.nx_drawing_versions (drawing_id, rev, title, content, reason, element_count, created_by)
    values (d.id, d.rev, d.title, d.content, coalesce(p_snapshot, 'auto'), d.element_count, p_uid);
  end if;
  return jsonb_build_object('ok', true, 'rev', d.rev, 'updated_at', d.updated_at);
end $$;
revoke execute on function public.nx_draw_save_as(uuid, uuid, integer, text, jsonb, text, uuid, text, integer, text, boolean) from public, anon, authenticated;

create or replace function public.nx_draw_save(
  p_id uuid, p_base_rev integer, p_title text, p_content jsonb, p_thumb text default null,
  p_project_id uuid default null, p_project_name text default null, p_element_count integer default 0,
  p_snapshot text default null, p_force boolean default false)
 returns jsonb language sql security definer set search_path to '' as $$
  select public.nx_draw_save_as(auth.uid(), p_id, p_base_rev, p_title, p_content, p_thumb, p_project_id, p_project_name, p_element_count, p_snapshot, p_force)
$$;
revoke execute on function public.nx_draw_save(uuid, integer, text, jsonb, text, uuid, text, integer, text, boolean) from public, anon;
grant execute on function public.nx_draw_save(uuid, integer, text, jsonb, text, uuid, text, integer, text, boolean) to authenticated;

-- Version wiederherstellen (legt den aktuellen Stand vorher als Version ab)
create or replace function public.nx_draw_restore(p_version bigint)
 returns jsonb language plpgsql security definer set search_path to '' as $$
declare v public.nx_drawing_versions; d public.nx_drawings;
begin
  select * into v from public.nx_drawing_versions where id = p_version;
  if not found then raise exception 'Version nicht gefunden.' using errcode = 'P0002'; end if;
  select * into d from public.nx_drawings where id = v.drawing_id;
  if public.nx_draw_role(d.id) not in ('owner', 'edit') then raise exception 'Keine Schreibrechte.' using errcode = '42501'; end if;
  return public.nx_draw_save_as(auth.uid(), d.id, d.rev, v.title, v.content, null, d.project_id, d.project_name, v.element_count, 'restore', false);
end $$;
revoke execute on function public.nx_draw_restore(bigint) from public, anon;
grant execute on function public.nx_draw_restore(bigint) to authenticated;

-- ---------------------------------------------------------------- Freigaben
create or replace function public.nx_draw_share(p_id uuid, p_email text, p_role text default 'view')
 returns jsonb language plpgsql security definer set search_path to '' as $$
declare target uuid;
begin
  if p_role not in ('view', 'edit') then raise exception 'Ungültige Rolle.' using errcode = '22023'; end if;
  if not exists (select 1 from public.nx_drawings where id = p_id and owner_id = auth.uid()) then
    raise exception 'Nur die Eigentümerin kann teilen.' using errcode = '42501';
  end if;
  select u.id into target from auth.users u where lower(u.email) = lower(trim(p_email)) and u.email_confirmed_at is not null limit 1;
  -- Absichtlich gleiche Antwort, ob es das Konto gibt oder nicht (keine Konten-Erkennung über diese Funktion)
  if target is null or target = auth.uid() then return jsonb_build_object('ok', true, 'pending', target is null); end if;
  insert into public.nx_drawing_shares (drawing_id, user_id, role) values (p_id, target, p_role)
  on conflict (drawing_id, user_id) do update set role = excluded.role;
  return jsonb_build_object('ok', true, 'pending', false);
end $$;
revoke execute on function public.nx_draw_share(uuid, text, text) from public, anon;
grant execute on function public.nx_draw_share(uuid, text, text) to authenticated;

-- Freigaben einer Zeichnung mit E-Mail (nur für die Eigentümerin)
create or replace function public.nx_draw_shares(p_id uuid)
 returns table (user_id uuid, email text, role text, created_at timestamptz)
 language sql stable security definer set search_path to '' as $$
  select s.user_id, u.email::text, s.role, s.created_at
  from public.nx_drawing_shares s join auth.users u on u.id = s.user_id
  join public.nx_drawings d on d.id = s.drawing_id
  where s.drawing_id = p_id and d.owner_id = auth.uid()
  order by s.created_at
$$;
revoke execute on function public.nx_draw_shares(uuid) from public, anon;
grant execute on function public.nx_draw_shares(uuid) to authenticated;

-- Öffentlicher Nur-Lese-Link (an/aus). Gibt das Token zurück oder null.
create or replace function public.nx_draw_set_link(p_id uuid, p_on boolean)
 returns text language plpgsql security definer set search_path to '' as $$
declare t text;
begin
  if not exists (select 1 from public.nx_drawings where id = p_id and owner_id = auth.uid()) then
    raise exception 'Nur die Eigentümerin kann Links erstellen.' using errcode = '42501';
  end if;
  if p_on then
    update public.nx_drawings set share_token = coalesce(share_token, encode(extensions.gen_random_bytes(16), 'hex')) where id = p_id returning share_token into t;
  else
    update public.nx_drawings set share_token = null where id = p_id;
  end if;
  return t;
end $$;
revoke execute on function public.nx_draw_set_link(uuid, boolean) from public, anon;
grant execute on function public.nx_draw_set_link(uuid, boolean) to authenticated;

create or replace function public.nx_draw_public(p_token text)
 returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('id', d.id, 'title', d.title, 'content', d.content, 'updated_at', d.updated_at)
  from public.nx_drawings d
  where p_token ~ '^[0-9a-f]{32}$' and d.share_token = p_token and d.deleted_at is null
$$;
grant execute on function public.nx_draw_public(text) to anon, authenticated;

-- ---------------------------------------------------------------- Zugangsschlüssel (Desktop-App, Claude/MCP)
create or replace function public.nx_draw_token_create(p_name text, p_scopes text[] default array['read'], p_days integer default 90)
 returns jsonb language plpgsql security definer set search_path to '' as $$
declare raw text; t public.nx_draw_tokens;
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet.' using errcode = '28000'; end if;
  if (select count(*) from public.nx_draw_tokens where owner_id = auth.uid() and revoked_at is null and expires_at > now()) >= 20 then
    raise exception 'Höchstens 20 aktive Schlüssel.' using errcode = '54000';
  end if;
  raw := 'nxd_' || encode(extensions.gen_random_bytes(24), 'hex');
  insert into public.nx_draw_tokens (owner_id, name, token_hash, prefix, scopes, expires_at)
  values (auth.uid(), left(coalesce(nullif(trim(p_name), ''), 'Schlüssel'), 80), encode(extensions.digest(raw, 'sha256'), 'hex'), left(raw, 10),
          p_scopes, now() + make_interval(days => least(greatest(coalesce(p_days, 90), 1), 365)))
  returning * into t;
  return jsonb_build_object('id', t.id, 'token', raw, 'expires_at', t.expires_at, 'scopes', t.scopes);
end $$;
revoke execute on function public.nx_draw_token_create(text, text[], integer) from public, anon;
grant execute on function public.nx_draw_token_create(text, text[], integer) to authenticated;

create or replace function public.nx_draw_token_revoke(p_id uuid)
 returns void language sql security definer set search_path to '' as $$
  update public.nx_draw_tokens set revoked_at = now() where id = p_id and owner_id = auth.uid() and revoked_at is null
$$;
revoke execute on function public.nx_draw_token_revoke(uuid) from public, anon;
grant execute on function public.nx_draw_token_revoke(uuid) to authenticated;

-- Eine Schnittstelle für Schlüssel-Clients. Aktionen: whoami, list, get, versions, save, create.
-- Gelöscht wird hierüber nie etwas. Fehler mit eigenen Codes, ungültige Schlüssel werden nicht unterschieden.
create or replace function public.nx_draw_api(p_token text, p_action text, p_args jsonb default '{}'::jsonb)
 returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  t public.nx_draw_tokens;
  q text;
  lim integer;
  r jsonb;
  d public.nx_drawings;
  v_id uuid;
begin
  if p_token is null or p_token !~ '^nxd_[0-9a-f]{48}$' then raise exception 'Ungültiger Schlüssel.' using errcode = '28000'; end if;
  select * into t from public.nx_draw_tokens where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');
  if not found or t.revoked_at is not null or t.expires_at < now() then raise exception 'Ungültiger Schlüssel.' using errcode = '28000'; end if;
  update public.nx_draw_tokens set last_used_at = now() where id = t.id and (last_used_at is null or last_used_at < now() - interval '1 minute');
  p_args := coalesce(p_args, '{}'::jsonb);

  if p_action = 'whoami' then
    return jsonb_build_object('name', t.name, 'scopes', t.scopes, 'expires_at', t.expires_at);
  end if;

  if p_action = 'list' then
    q := nullif(trim(p_args->>'query'), '');
    lim := least(greatest(coalesce((p_args->>'limit')::int, 50), 1), 200);
    select coalesce(jsonb_agg(x order by x->>'updated_at' desc), '[]'::jsonb) into r from (
      select jsonb_build_object('id', d2.id, 'title', d2.title, 'project', d2.project_name, 'project_id', d2.project_id, 'favorite', d2.favorite, 'tags', d2.tags,
        'element_count', d2.element_count, 'rev', d2.rev, 'updated_at', d2.updated_at, 'created_at', d2.created_at,
        'role', case when d2.owner_id = t.owner_id then 'owner' else s.role end) as x
      from public.nx_drawings d2 left join public.nx_drawing_shares s on s.drawing_id = d2.id and s.user_id = t.owner_id
      where (d2.owner_id = t.owner_id or s.user_id is not null) and d2.deleted_at is null
        and (q is null or d2.title ilike '%' || replace(replace(q, '%', '\%'), '_', '\_') || '%' or d2.project_name ilike '%' || replace(replace(q, '%', '\%'), '_', '\_') || '%')
        and (p_args->>'since' is null or d2.updated_at > (p_args->>'since')::timestamptz)
      order by d2.updated_at desc limit lim) sub;
    return r;
  end if;

  if p_action in ('get', 'versions') then
    select * into d from public.nx_drawings where id = (p_args->>'id')::uuid;
    if not found or public.nx_draw_role(d.id, t.owner_id) is null then raise exception 'Zeichnung nicht gefunden.' using errcode = 'P0002'; end if;
    if p_action = 'get' then
      return jsonb_build_object('id', d.id, 'title', d.title, 'project', d.project_name, 'project_id', d.project_id, 'favorite', d.favorite, 'tags', d.tags,
        'rev', d.rev, 'content', d.content, 'updated_at', d.updated_at, 'created_at', d.created_at, 'element_count', d.element_count,
        'deleted_at', d.deleted_at, 'role', public.nx_draw_role(d.id, t.owner_id));
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'rev', v.rev, 'title', v.title, 'reason', v.reason, 'element_count', v.element_count, 'created_at', v.created_at) order by v.created_at desc), '[]'::jsonb)
      into r from (select * from public.nx_drawing_versions where drawing_id = d.id order by created_at desc limit 60) v;
    return r;
  end if;

  if p_action in ('save', 'create') then
    if not ('write' = any(t.scopes)) then raise exception 'Dieser Schlüssel darf nur lesen.' using errcode = '42501'; end if;
    -- Schreibbremse: höchstens 120 Schreibvorgänge pro Stunde und Schlüssel
    if (select count(*) from public.nx_drawing_versions v join public.nx_drawings d3 on d3.id = v.drawing_id
         where v.created_by = t.owner_id and v.reason = 'api' and v.created_at > now() - interval '1 hour') > 120 then
      raise exception 'Zu viele Schreibvorgänge, bitte später erneut.' using errcode = '54000';
    end if;
    v_id := coalesce((p_args->>'id')::uuid, gen_random_uuid());
    if p_action = 'create' and exists (select 1 from public.nx_drawings where id = v_id) then
      raise exception 'ID existiert bereits.' using errcode = '23505';
    end if;
    if p_action = 'save' and not exists (select 1 from public.nx_drawings where id = v_id) and p_args->>'id' is null then
      raise exception 'id fehlt.' using errcode = '22023';
    end if;
    return public.nx_draw_save_as(t.owner_id, v_id, coalesce((p_args->>'base_rev')::int, 0),
      p_args->>'title', p_args->'content', nullif(p_args->>'thumb', ''), (p_args->>'project_id')::uuid, p_args->>'project', coalesce((p_args->>'element_count')::int, 0),
      'api', false) || jsonb_build_object('id', v_id);
  end if;

  raise exception 'Unbekannte Aktion.' using errcode = '22023';
end $$;
revoke execute on function public.nx_draw_api(text, text, jsonb) from public;
grant execute on function public.nx_draw_api(text, text, jsonb) to anon, authenticated;
