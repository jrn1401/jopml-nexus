-- KI-Schlüssel gemeinsam nutzen: Nexus ↔ Creator Suite (beide Richtungen).
--
-- Die Klartext-Schlüssel liegen in Nexus weiter nur im Supabase Vault (cc_connections.secret_id). Die Creator-Suite-Engine
-- (Server auf dem PC, nie der Browser) bekommt einen eigenen Verbindungsschlüssel nxs_… und darf damit
--   * pull: die eigenen KI-Schlüssel (nur KI-Anbieter, nie Netlify/Eventfrog …) abholen und dort verschlüsselt speichern,
--   * push: in der Suite eingetragene KI-Schlüssel nach Nexus geben (landen im Vault wie jeder andere Schlüssel).
-- Der Verbindungsschlüssel wird nur gehasht gespeichert, ist pro Konto genau einer (neu erzeugen = alter ungültig,
-- das ist die Rotation), läuft nach 90 Tagen ab und ist gebremst (60 Abrufe/Stunde). Mehrere Schlüssel je Anbieter
-- bleiben in Nexus erhalten (nx-api rotiert sie); die Suite nimmt je Anbieter den neuesten funktionierenden.
-- Mehrfach ausführbar.

create table if not exists public.nx_ai_key_links (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  key_hash text not null unique,
  hint text not null,
  label text not null default 'Creator Suite',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '90 days',
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index if not exists nx_ai_key_links_owner on public.nx_ai_key_links(owner_id) where revoked_at is null;
create table if not exists public.nx_ai_key_link_hits (
  link_id uuid not null references public.nx_ai_key_links(id) on delete cascade,
  kind text not null check (kind in ('pull', 'push')),
  at timestamptz not null default now()
);
create index if not exists nx_ai_key_link_hits_link on public.nx_ai_key_link_hits(link_id, at);
alter table public.nx_ai_key_links enable row level security;
alter table public.nx_ai_key_link_hits enable row level security;
revoke all on public.nx_ai_key_links, public.nx_ai_key_link_hits from anon, authenticated;

-- Nur diese Anbieter werden geteilt (Namen wie in der Creator Suite)
create or replace function public.nx_ai_shareable(p text) returns boolean
language sql immutable set search_path = '' as $$
  select p = any (array['gemini','groq','openai','anthropic','nvidia','mistral','openrouter','deepseek','xai','together','cerebras','fal','elevenlabs'])
$$;

-- Neuen Verbindungsschlüssel erzeugen (alter wird sofort ungültig). Klartext nur in dieser Antwort.
create or replace function public.nx_ai_keylink_create(p_label text default 'Creator Suite') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.nx_ai_google_uid(); k text := public.nx_ai_new_secret('nxs_');
begin
  update public.nx_ai_key_links set revoked_at = now() where owner_id = uid and revoked_at is null;
  insert into public.nx_ai_key_links(owner_id, key_hash, hint, label)
  values (uid, public.nx_ai_hash(k), '…' || right(k, 4), left(coalesce(nullif(trim(p_label), ''), 'Creator Suite'), 60));
  return jsonb_build_object('key', k, 'hint', '…' || right(k, 4), 'expires_at', now() + interval '90 days');
end $$;

create or replace function public.nx_ai_keylink_revoke() returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.nx_ai_key_links set revoked_at = now() where owner_id = public.nx_ai_google_uid() and revoked_at is null;
end $$;

create or replace function public.nx_ai_keylink_status() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object('active', true, 'hint', hint, 'label', label, 'created_at', created_at,
      'expires_at', expires_at, 'last_used_at', last_used_at)
    from public.nx_ai_key_links where owner_id = auth.uid() and revoked_at is null and expires_at > now()
    order by created_at desc limit 1), jsonb_build_object('active', false))
$$;

-- Verbindungsschlüssel prüfen → Besitzer; bremst und vermerkt die Nutzung
create or replace function public._nx_ai_keylink_owner(p_link text, p_kind text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare k text := lower(trim(coalesce(p_link, ''))); l public.nx_ai_key_links;
begin
  if k !~ '^nxs_[0-9a-f]{48}$' then raise exception 'Verbindungsschlüssel ungültig'; end if;
  select * into l from public.nx_ai_key_links
   where key_hash = public.nx_ai_hash(k) and revoked_at is null and expires_at > now();
  if l.id is null then raise exception 'Verbindungsschlüssel ungültig, abgelaufen oder ersetzt'; end if;
  if (select count(*) from public.nx_ai_key_link_hits where link_id = l.id and at > now() - interval '1 hour') >= 60 then
    raise exception 'Zu viele Abrufe – bitte später erneut versuchen';
  end if;
  insert into public.nx_ai_key_link_hits(link_id, kind) values (l.id, p_kind);
  update public.nx_ai_key_links set last_used_at = now() where id = l.id;
  return l.owner_id;
end $$;

-- Nexus → Suite: eigene KI-Schlüssel (neueste zuerst; fehlerhafte nicht)
create or replace function public.nx_ai_keylink_pull(p_link text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public._nx_ai_keylink_owner(p_link, 'pull');
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'provider', c.provider, 'label', c.label, 'hint', c.hint,
      'key', s.decrypted_secret, 'created_at', c.created_at) order by c.created_at desc)
    from public.cc_connections c join vault.decrypted_secrets s on s.id = c.secret_id
    where c.owner_id = uid and public.nx_ai_shareable(c.provider) and coalesce(c.status, '') <> 'error'), '[]'::jsonb);
end $$;

-- Suite → Nexus: Schlüssel übernehmen (gleicher Anbieter + gleiche Endung = schon da)
create or replace function public.nx_ai_keylink_push(p_link text, p_provider text, p_secret text, p_label text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public._nx_ai_keylink_owner(p_link, 'push'); s text := trim(coalesce(p_secret, '')); cid uuid;
begin
  if not public.nx_ai_shareable(p_provider) then raise exception 'Anbieter wird nicht geteilt'; end if;
  if char_length(s) < 8 or char_length(s) > 500 or s ~ '\s' then raise exception 'Schlüssel ungültig'; end if;
  select id into cid from public.cc_connections
   where owner_id = uid and provider = p_provider and hint = '…' || right(s, 4) limit 1;
  if cid is not null then return jsonb_build_object('id', cid, 'created', false); end if;
  cid := public.cc_conn_store(uid, p_provider, coalesce(nullif(trim(p_label), ''), p_provider || ' (Creator Suite)'),
    'Creator Suite', s, jsonb_build_object('from', 'creator-suite'));
  return jsonb_build_object('id', cid, 'created', true);
end $$;

-- Aufräumen: Nutzungszeilen nach 2 Tagen
create or replace function public.nx_ai_keylink_cleanup() returns void
language sql security definer set search_path = '' as $$
  delete from public.nx_ai_key_link_hits where at < now() - interval '2 days';
  delete from public.nx_ai_key_links where revoked_at < now() - interval '30 days' or expires_at < now() - interval '30 days';
$$;

revoke all on function public.nx_ai_shareable(text), public.nx_ai_keylink_create(text), public.nx_ai_keylink_revoke(),
  public.nx_ai_keylink_status(), public._nx_ai_keylink_owner(text, text), public.nx_ai_keylink_pull(text),
  public.nx_ai_keylink_push(text, text, text, text), public.nx_ai_keylink_cleanup() from public, anon, authenticated;
grant execute on function public.nx_ai_keylink_create(text), public.nx_ai_keylink_revoke(),
  public.nx_ai_keylink_status() to authenticated;
-- Die Engine ruft ohne Anmeldung (nur mit dem Verbindungsschlüssel) auf
grant execute on function public.nx_ai_keylink_pull(text), public.nx_ai_keylink_push(text, text, text, text) to anon, authenticated;

select cron.unschedule('nx_ai_keylink_daily') where exists (select 1 from cron.job where jobname = 'nx_ai_keylink_daily');
select cron.schedule('nx_ai_keylink_daily', '17 4 * * *', 'select public.nx_ai_keylink_cleanup()');
