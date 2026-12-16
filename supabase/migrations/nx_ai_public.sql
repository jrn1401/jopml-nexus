-- KI-Netz für alle (15.12.2026). Baut auf nx_ai_net.sql auf; mehrfach ausführbar.
--
-- * Zugang (KI-Netz UND Creator Suite) nur als Mitglied. Mitglied wird man per Zugangsschlüssel (nxz_) von jrn
--   (Stufe „freund“: Rechenleistung kostenlos, Limit 200) oder per Selbst-Beitritt mit Google (Stufe „basis“,
--   Limit 20). Stufe „abo“ ist für spätere Abo-Modelle vorgesehen (noch ohne Bezahlung). Einlösen stuft hoch.
--   Die Creator Engine fragt nx_ai_me() → creator (= Admin oder Mitglied und nicht gesperrt).
-- * Eigene PCs als Rechenknoten (eigenes nxw_-Token, nur chat/generate/embed, höchstens 5).
-- * Teilen: Wer eigene PCs beisteuert, bekommt mehr Anfragen pro Tag (+100 je aktivem PC, höchstens 3).
-- * Datenschutz: PCs anderer Leute („Community-Knoten“, nicht vertrauenswürdig) bekommen nur Aufgaben ihres
--   Besitzers oder von Personen, die das ausdrücklich erlauben (nx_ai_set_community). Vertrauenswürdig sind nur
--   vom Admin angelegte Knoten.

-- ---------------------------------------------------------------- Spalten
alter table public.nx_ai_members add column if not exists tier text not null default 'freund';
alter table public.nx_ai_members alter column tier set default 'basis';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'nx_ai_members_tier_check') then
    alter table public.nx_ai_members add constraint nx_ai_members_tier_check check (tier in ('basis','freund','abo'));
  end if;
end $$;
alter table public.nx_ai_members add column if not exists community boolean not null default false;

alter table public.nx_ai_workers add column if not exists trusted boolean not null default true;
alter table public.nx_ai_workers alter column trusted set default false;
create index if not exists nx_ai_workers_owner on public.nx_ai_workers(created_by) where revoked_at is null;

-- ---------------------------------------------------------------- Hilfen
-- Tageslimit inkl. Bonus für beigesteuerte PCs (aktiv in den letzten 24 h)
create or replace function public.nx_ai_effective_limit(p_user uuid) returns int
language sql stable security definer set search_path = '' as $$
  select coalesce((select daily_limit from public.nx_ai_members where user_id = p_user), 0)
       + 100 * least(3, (select count(*) from public.nx_ai_workers w
                          where w.created_by = p_user and w.revoked_at is null and w.last_seen > now() - interval '1 day'))::int
$$;

-- ---------------------------------------------------------------- Mitglieder
create or replace function public.nx_ai_me() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid(); m public.nx_ai_members; used int; adm boolean;
begin
  if uid is null then return jsonb_build_object('signed_in', false); end if;
  select * into m from public.nx_ai_members where user_id = uid;
  select count(*) into used from public.nx_ai_jobs where user_id = uid and kind <> 'restore' and created_at > now() - interval '1 day';
  adm := public.cc_is_admin();
  return jsonb_build_object('signed_in', true,
    'google', not coalesce((select is_anonymous from auth.users where id = uid), true),
    'member', m.user_id is not null, 'blocked', m.blocked_at is not null,
    'admin', adm, 'tier', m.tier,
    -- Creator Suite: Admin oder Mitglied (Schlüssel eingelöst oder selbst beigetreten) und nicht gesperrt
    'creator', adm or (m.user_id is not null and m.blocked_at is null),
    'community', coalesce(m.community, false),
    'daily_limit', case when m.user_id is not null then public.nx_ai_effective_limit(uid) end, 'used_today', used,
    'workers', (select count(*) from public.nx_ai_workers where created_by = uid and revoked_at is null));
end $$;

-- Selbst beitreten (ohne Schlüssel): Stufe „basis“
create or replace function public.nx_ai_join() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.nx_ai_google_uid();
begin
  insert into public.nx_ai_members(user_id, tier, daily_limit) values (uid, 'basis', 20) on conflict (user_id) do nothing;
  return public.nx_ai_me();
end $$;

-- Zugangsschlüssel einlösen: wie bisher einmalig und kontogebunden; gibt Stufe „freund“ (auch als Upgrade von „basis“)
create or replace function public.nx_ai_redeem(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.nx_ai_google_uid(); code text := lower(trim(coalesce(p_code, ''))); inv uuid; m public.nx_ai_members;
begin
  select * into m from public.nx_ai_members where user_id = uid;
  if m.user_id is not null and m.tier <> 'basis' then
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
  if m.user_id is null then
    insert into public.nx_ai_members(user_id, invite_id, tier, daily_limit) values (uid, inv, 'freund', 200);
  else
    update public.nx_ai_members set tier = 'freund', invite_id = inv, daily_limit = greatest(daily_limit, 200) where user_id = uid;
  end if;
  return jsonb_build_object('ok', true, 'already', false, 'upgraded', m.user_id is not null);
end $$;

create or replace function public.nx_ai_set_community(p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.nx_ai_members set community = coalesce(p_on, false) where user_id = public.nx_ai_need_member();
end $$;

-- Anfrage stellen: Limit inkl. PC-Bonus (Rest wie in nx_ai_net.sql)
create or replace function public.nx_ai_submit(p_kind text, p_model text, p_input jsonb, p_priority int default 2)
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.nx_ai_need_member(); lim int := public.nx_ai_effective_limit(uid); jid uuid;
begin
  if p_kind not in ('chat','generate','embed') then raise exception 'Unbekannte Aufgabenart'; end if;
  if p_model is null or p_model !~ '^[a-z0-9][a-z0-9._:/-]{0,80}$' then raise exception 'Modellname ungültig'; end if;
  if p_input is null or jsonb_typeof(p_input) <> 'object' or octet_length(p_input::text) > 65536 then
    raise exception 'Anfrage leer oder größer als 64 KB';
  end if;
  if (select count(*) from public.nx_ai_jobs where user_id = uid and kind <> 'restore' and created_at > now() - interval '1 day') >= lim then
    raise exception 'Tageslimit erreicht (% Anfragen) – eigener PC im KI-Netz gibt +100', lim;
  end if;
  if (select count(*) from public.nx_ai_jobs where user_id = uid and status in ('queued','running')) >= 5 then
    raise exception 'Höchstens 5 offene Anfragen gleichzeitig';
  end if;
  insert into public.nx_ai_jobs(user_id, kind, model, input, priority)
  values (uid, p_kind, p_model, p_input, greatest(1, least(coalesce(p_priority, 2), 3))) returning id into jid;
  return jid;
end $$;

-- Welche Modelle für mich erreichbar sind: vertrauenswürdige Knoten, eigene Knoten, Community nur mit Erlaubnis
create or replace function public.nx_ai_models() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := public.nx_ai_need_member(); comm boolean;
begin
  select community into comm from public.nx_ai_members where user_id = uid;
  return coalesce((
    select jsonb_agg(jsonb_build_object('model', m, 'nodes', n, 'always_on', ao) order by m)
      from (select unnest(models) m, count(*) n, bool_or(role = 'oracle') ao
              from public.nx_ai_workers
             where revoked_at is null and last_seen > now() - interval '2 minutes'
               and kinds && array['chat','generate','embed']
               and (trusted or created_by = uid or comm)
             group by 1) s), '[]'::jsonb);
end $$;

-- Aufgabe übernehmen: Community-Knoten nur für Aufgaben des Besitzers oder mit Erlaubnis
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
     and q.kind = any(case when 'archive' = any(w.kinds) and w.trusted then w.kinds || '{restore}'::text[] else w.kinds end)
     and (q.kind = 'restore' or q.model = any(w.models))
     and not exists (select 1 from public.nx_ai_members m where m.user_id = q.user_id and m.blocked_at is not null)
     and (w.trusted or q.user_id = w.created_by
          or exists (select 1 from public.nx_ai_members m where m.user_id = q.user_id and m.community))
   order by (q.user_id = w.created_by) desc, q.priority desc, q.created_at
   for update skip locked limit 1;
  if j.id is null then return null; end if;
  update public.nx_ai_jobs set status = 'running', worker_id = w.id, attempts = attempts + 1,
         claimed_at = now(), lease_until = now() + interval '300 seconds'
   where id = j.id;
  return jsonb_build_object('id', j.id, 'kind', j.kind, 'model', j.model, 'input', j.input,
    'user_id', case when j.kind = 'restore' then j.user_id end, 'attempt', j.attempts + 1);
end $$;

-- ---------------------------------------------------------------- Eigene PCs
create or replace function public.nx_ai_my_worker_create(p_name text, p_max_parallel int default 1) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.nx_ai_need_member(); t text := public.nx_ai_new_secret('nxw_'); wid uuid;
begin
  if char_length(trim(coalesce(p_name, ''))) = 0 then raise exception 'Name fehlt'; end if;
  if (select count(*) from public.nx_ai_workers where created_by = uid and revoked_at is null) >= 5 then
    raise exception 'Höchstens 5 eigene PCs';
  end if;
  if (select count(*) from public.nx_ai_workers where revoked_at is null) >= 500 then raise exception 'KI-Netz ist voll'; end if;
  insert into public.nx_ai_workers(name, role, prefix, token_hash, kinds, max_parallel, created_by, trusted)
  values (left(trim(p_name), 80), 'pc', left(t, 10), public.nx_ai_hash(t), '{chat,generate,embed}',
          greatest(1, least(coalesce(p_max_parallel, 1), 4)), uid, public.cc_is_admin())
  returning id into wid;
  return jsonb_build_object('id', wid, 'token', t, 'prefix', left(t, 10));
end $$;

create or replace function public.nx_ai_my_worker_revoke(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.nx_ai_google_uid();
begin
  update public.nx_ai_workers set revoked_at = now() where id = p_id and created_by = uid and revoked_at is null;
  if not found then raise exception 'PC nicht gefunden'; end if;
  update public.nx_ai_jobs set status = 'queued', worker_id = null, lease_until = null, partial = null
   where worker_id = p_id and status = 'running';
end $$;

-- Meine Übersicht: Stufe, Limit, eigene PCs, letzte eigene Anfragen, Netz gesamt (ohne fremde Daten)
create or replace function public.nx_ai_my_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := public.nx_ai_google_uid();
begin
  return jsonb_build_object('me', public.nx_ai_me(),
    'workers', coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'prefix', w.prefix, 'models', w.models,
        'last_seen', w.last_seen, 'online', w.last_seen > now() - interval '2 minutes', 'trusted', w.trusted,
        'running', (select count(*) from public.nx_ai_jobs j where j.worker_id = w.id and j.status = 'running'),
        'done_24h', (select count(*) from public.nx_ai_jobs j where j.worker_id = w.id and j.status = 'done' and j.finished_at > now() - interval '1 day'))
        order by w.created_at)
      from public.nx_ai_workers w where w.created_by = uid and w.revoked_at is null), '[]'::jsonb),
    'jobs', coalesce((select jsonb_agg(jsonb_build_object('id', j.id, 'kind', j.kind, 'model', j.model, 'status', j.status,
        'created_at', j.created_at, 'finished_at', j.finished_at, 'error', j.error) order by j.created_at desc)
      from (select * from public.nx_ai_jobs where user_id = uid order by created_at desc limit 20) j), '[]'::jsonb),
    'network', jsonb_build_object(
      'online', (select count(*) from public.nx_ai_workers where revoked_at is null and last_seen > now() - interval '2 minutes'),
      'members', (select count(*) from public.nx_ai_members where blocked_at is null),
      'models', (select count(distinct m) from public.nx_ai_workers, unnest(models) m where revoked_at is null and last_seen > now() - interval '2 minutes')));
end $$;

-- ---------------------------------------------------------------- Admin
-- Admin-Knoten sind vertrauenswürdig (dürfen fremde Aufgaben und den Tresor bearbeiten)
create or replace function public.nx_ai_admin_worker_create(p_name text, p_role text default 'pc', p_kinds text[] default '{chat,generate,embed}', p_max_parallel int default 1)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.nx_ai_need_admin(); t text := public.nx_ai_new_secret('nxw_'); wid uuid;
begin
  if char_length(trim(coalesce(p_name, ''))) = 0 then raise exception 'Name fehlt'; end if;
  if p_role not in ('pc','oracle') then raise exception 'Rolle ungültig'; end if;
  if coalesce(array_length(p_kinds, 1), 0) = 0 or not p_kinds <@ array['chat','generate','embed','archive'] then
    raise exception 'Aufgabenarten ungültig';
  end if;
  if (select count(*) from public.nx_ai_workers where revoked_at is null and trusted) >= 50 then raise exception 'Höchstens 50 Rechenknoten'; end if;
  insert into public.nx_ai_workers(name, role, prefix, token_hash, kinds, max_parallel, created_by, trusted)
  values (left(trim(p_name), 80), p_role, left(t, 10), public.nx_ai_hash(t), p_kinds, greatest(1, least(coalesce(p_max_parallel, 1), 8)), uid, true)
  returning id into wid;
  return jsonb_build_object('id', wid, 'token', t, 'prefix', left(t, 10));
end $$;

create or replace function public.nx_ai_admin_member_tier(p_user uuid, p_tier text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.nx_ai_need_admin();
  if p_tier not in ('basis','freund','abo') then raise exception 'Stufe ungültig'; end if;
  update public.nx_ai_members set tier = p_tier where user_id = p_user;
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
        'daily_limit', m.daily_limit, 'blocked', m.blocked_at is not null, 'tier', m.tier, 'community', m.community,
        'workers', (select count(*) from public.nx_ai_workers w where w.created_by = m.user_id and w.revoked_at is null),
        'used_today', (select count(*) from public.nx_ai_jobs j where j.user_id = m.user_id and j.kind <> 'restore' and j.created_at > now() - interval '1 day'))
        order by m.joined_at desc)
      from public.nx_ai_members m join auth.users u on u.id = m.user_id), '[]'::jsonb),
    'workers', coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'role', w.role, 'prefix', w.prefix, 'kinds', w.kinds,
        'max_parallel', w.max_parallel, 'models', w.models, 'info', w.info, 'last_seen', w.last_seen, 'trusted', w.trusted, 'owner', u.email,
        'online', w.last_seen > now() - interval '2 minutes',
        'running', (select count(*) from public.nx_ai_jobs j where j.worker_id = w.id and j.status = 'running')) order by w.trusted desc, w.created_at)
      from public.nx_ai_workers w left join auth.users u on u.id = w.created_by where w.revoked_at is null), '[]'::jsonb),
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

-- ---------------------------------------------------------------- Rechte
do $$ declare f text; begin
  foreach f in array array['nx_ai_effective_limit(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['nx_ai_me()','nx_ai_join()','nx_ai_redeem(text)','nx_ai_set_community(boolean)','nx_ai_submit(text,text,jsonb,integer)',
    'nx_ai_models()','nx_ai_my_worker_create(text,integer)','nx_ai_my_worker_revoke(uuid)','nx_ai_my_overview()',
    'nx_ai_admin_worker_create(text,text,text[],integer)','nx_ai_admin_member_tier(uuid,text)','nx_ai_admin_overview()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['nx_ai_worker_claim(text)'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
end $$;
