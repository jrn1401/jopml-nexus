-- JOPML Nexus – Persönlicher KI-Link: Jeder Nutzer erzeugt sich einen Link (Token nxm_…), über den Claude,
-- ChatGPT oder Gemini als MCP-Server in SEIN Konto eintragen: Aufgaben, Events (+ Posten), Projekte, Ideen,
-- Websites lesen. Admins (jopml_admins / cc_roles admin) arbeiten auf den Admin-Daten (cc_*), alle anderen auf
-- ihren eigenen nx_*-Daten. Kein Löschen. Token nur als SHA-256-Hash gespeichert, jederzeit widerrufbar.
-- Die Edge Function nx-mcp ruft nur nx_mcp_call auf (anon-Recht); die Tabelle selbst ist für niemanden lesbar.
-- Braucht nx_ai_net.sql (nx_ai_hash, nx_ai_new_secret). Mehrfach ausführbar.

create table if not exists public.nx_mcp_links (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  label text not null default 'KI-Link' check (char_length(label) between 1 and 60),
  prefix text not null,
  token_hash text not null unique,
  can_write boolean not null default true,
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  last_used_at timestamptz,
  last_client text,
  calls bigint not null default 0,
  win_start timestamptz not null default now(),
  win_count int not null default 0,
  revoked_at timestamptz
);
create index if not exists nx_mcp_links_owner on public.nx_mcp_links(owner_id);
alter table public.nx_mcp_links enable row level security;
revoke all on public.nx_mcp_links from anon, authenticated;

create or replace function public.nx_mcp_is_admin(p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.jopml_admins a where a.user_id = p_uid)
      or exists (select 1 from public.cc_roles r where r.user_id = p_uid and r.role = 'admin')
$$;
revoke all on function public.nx_mcp_is_admin(uuid) from public, anon, authenticated;

-- Link erzeugen (angemeldet, keine anonymen Gäste). Klartext kommt genau einmal zurück.
create or replace function public.nx_mcp_link_create(p_label text default 'KI-Link', p_write boolean default true, p_days int default 90)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); tok text; rid uuid; anon boolean;
begin
  if uid is null then raise exception 'Bitte anmelden'; end if;
  select coalesce(u.is_anonymous, false) into anon from auth.users u where u.id = uid;
  if anon then raise exception 'Gastkonten können keinen KI-Link erzeugen'; end if;
  if (select count(*) from public.nx_mcp_links where owner_id = uid and revoked_at is null) >= 10 then
    raise exception 'Höchstens 10 aktive KI-Links – bitte einen alten widerrufen';
  end if;
  if p_days is not null and (p_days < 1 or p_days > 365) then raise exception 'Gültigkeit 1–365 Tage'; end if;
  tok := public.nx_ai_new_secret('nxm_');
  insert into public.nx_mcp_links(owner_id, label, prefix, token_hash, can_write, expires_at)
  values (uid, left(coalesce(nullif(trim(p_label), ''), 'KI-Link'), 60), left(tok, 10), public.nx_ai_hash(tok),
          coalesce(p_write, true), case when p_days is null then null else now() + make_interval(days => p_days) end)
  returning id into rid;
  return jsonb_build_object('id', rid, 'token', tok, 'admin', public.nx_mcp_is_admin(uid));
end $$;

create or replace function public.nx_mcp_links_list() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'label', label, 'prefix', prefix, 'can_write', can_write,
    'created_at', created_at, 'expires_at', expires_at, 'last_used_at', last_used_at, 'last_client', last_client,
    'calls', calls, 'revoked_at', revoked_at) order by created_at desc), '[]'::jsonb)
  from public.nx_mcp_links where owner_id = auth.uid()
$$;

create or replace function public.nx_mcp_link_revoke(p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.nx_mcp_links set revoked_at = now() where id = p_id and owner_id = auth.uid() and revoked_at is null;
  return found;
end $$;

-- Hilfen
create or replace function public.nx_mcp_txt(a jsonb, k text, n int, req boolean default false) returns text
language plpgsql immutable set search_path = '' as $$
declare v text := nullif(trim(a->>k), '');
begin
  if v is null and req then raise exception 'Feld „%“ fehlt', k; end if;
  if v is not null and char_length(v) > n then raise exception 'Feld „%“ zu lang (max. % Zeichen)', k, n; end if;
  return v;
end $$;

create or replace function public.nx_mcp_ts(a jsonb, k text) returns timestamptz
language plpgsql stable set search_path = '' as $$
begin
  if nullif(trim(a->>k), '') is null then return null; end if;
  return (a->>k)::timestamptz;
exception when others then raise exception 'Feld „%“: Datum im Format 2026-12-31 oder 2026-12-31T20:00:00+01:00', k;
end $$;

-- Ideen als „Ideen-Eingang …“-Zeichnung anlegen (der Ideen-Vault im Drawing Studio übernimmt sie beim Öffnen)
create or replace function public.nx_mcp_add_ideas(p_owner uuid, p_ideas jsonb, p_source text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare els jsonb := '[]'::jsonb; i int := 0; it jsonb; t text; note text; tags jsonb; did uuid; now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
begin
  if jsonb_typeof(p_ideas) <> 'array' or jsonb_array_length(p_ideas) = 0 then raise exception 'ideas: Liste mit mindestens einer Idee'; end if;
  if jsonb_array_length(p_ideas) > 50 then raise exception 'Höchstens 50 Ideen pro Aufruf'; end if;
  for it in select value from jsonb_array_elements(p_ideas) loop
    if jsonb_typeof(it) = 'string' then t := trim(it #>> '{}'); note := null; tags := null;
    else t := trim(it->>'text'); note := left(it->>'note', 4000);
         tags := case when jsonb_typeof(it->'tags') = 'array' then (select coalesce(jsonb_agg(left(x, 40)), '[]') from (select jsonb_array_elements_text(it->'tags') x limit 10) s) end;
    end if;
    t := replace(coalesce(t, ''), E'\n', ' ');
    if t = '' then continue; end if;
    if char_length(t) > 300 then raise exception 'Idee zu lang (max. 300 Zeichen): %…', left(t, 40); end if;
    els := els || jsonb_build_array(jsonb_build_object(
      'type', 'text', 'id', 'mcp' || md5(t || i::text || now_ms::text), 'x', 0, 'y', i * 36, 'width', 400, 'height', 27,
      'angle', 0, 'strokeColor', '#1e1e1e', 'backgroundColor', 'transparent', 'fillStyle', 'solid', 'strokeWidth', 2,
      'strokeStyle', 'solid', 'roughness', 1, 'opacity', 100, 'groupIds', '[]'::jsonb, 'frameId', null, 'roundness', null,
      'seed', 1 + i, 'version', 1, 'versionNonce', 1 + i, 'isDeleted', false, 'boundElements', null, 'updated', now_ms,
      'link', null, 'locked', false, 'text', t, 'originalText', t, 'fontSize', 20, 'fontFamily', 6, 'textAlign', 'left',
      'verticalAlign', 'top', 'containerId', null, 'autoResize', true, 'lineHeight', 1.35,
      'customData', jsonb_strip_nulls(jsonb_build_object('ideaNote', note, 'ideaTags', tags, 'ideaSource', p_source))));
    i := i + 1;
  end loop;
  if i = 0 then raise exception 'Keine Idee mit Text'; end if;
  insert into public.nx_drawings(owner_id, title, tags, content, element_count)
  values (p_owner, 'Ideen-Eingang ' || to_char(now() at time zone 'Europe/Berlin', 'YYYY-MM-DD HH24:MI'), array['ideen-eingang'],
          jsonb_build_object('type', 'excalidraw', 'version', 2, 'elements', els, 'appState', '{}'::jsonb, 'files', '{}'::jsonb,
                             'meta', jsonb_build_object('source', 'nx-mcp', 'client', p_source)), i)
  returning id into did;
  return jsonb_build_object('ok', true, 'ideas', i, 'inbox_drawing', did,
    'hint', 'Die Ideen erscheinen im Ideen-Vault des Drawing Studios, sobald der Nutzer ihn öffnet.');
end $$;
revoke all on function public.nx_mcp_add_ideas(uuid, jsonb, text) from public, anon, authenticated;

-- Werkzeugliste (für tools/list in der Edge Function: Beschreibung + JSON-Schema)
create or replace function public.nx_mcp_tools(p_write boolean) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_agg(t) from jsonb_array_elements($j$[
    {"name":"whoami","w":false,"description":"Zeigt, für welches Nexus-Konto dieser Link gilt und was er darf.","inputSchema":{"type":"object","properties":{}}},
    {"name":"list_tasks","w":false,"description":"Aufgaben des Nutzers auflisten (Standard: nur offene).","inputSchema":{"type":"object","properties":{"include_done":{"type":"boolean"},"limit":{"type":"integer","minimum":1,"maximum":200}}}},
    {"name":"add_task","w":true,"description":"Neue Aufgabe anlegen. due als ISO-Datum, priority 0 niedrig, 1 normal, 2 hoch.","inputSchema":{"type":"object","properties":{"title":{"type":"string","maxLength":200},"note":{"type":"string","maxLength":2000},"due":{"type":"string","description":"z. B. 2026-12-31T18:00:00+01:00"},"priority":{"type":"integer","minimum":0,"maximum":2},"project_id":{"type":"string"}},"required":["title"]}},
    {"name":"complete_task","w":true,"description":"Aufgabe als erledigt (oder mit done=false wieder offen) markieren.","inputSchema":{"type":"object","properties":{"id":{"type":"string"},"done":{"type":"boolean"}},"required":["id"]}},
    {"name":"list_events","w":false,"description":"Events des Nutzers mit Datum, Ort, Status und Anzahl Posten.","inputSchema":{"type":"object","properties":{"limit":{"type":"integer","minimum":1,"maximum":100}}}},
    {"name":"get_event","w":false,"description":"Ein Event mit allen Posten (Aufgaben, Kosten, Einnahmen, Ablauf, Schichten, Technik, Gäste).","inputSchema":{"type":"object","properties":{"id":{"type":"string"}},"required":["id"]}},
    {"name":"create_event","w":true,"description":"Event planen: Name, Datum, Ort, Beschreibung, Kapazität, Ticketpreis, Budget. Danach Posten mit add_event_items ergänzen.","inputSchema":{"type":"object","properties":{"name":{"type":"string","maxLength":120},"event_date":{"type":"string"},"location":{"type":"string","maxLength":300},"description":{"type":"string","maxLength":4000},"capacity":{"type":"integer","minimum":0},"ticket_price":{"type":"number","minimum":0},"budget":{"type":"number","minimum":0},"status":{"type":"string","enum":["idea","planning","confirmed"]}},"required":["name"]}},
    {"name":"add_event_items","w":true,"description":"Posten zu einem Event hinzufügen (max. 50). kind: task, cost, income, guest, schedule, shift, tech, location, post. amount in Euro bei cost/income, at = Zeitpunkt bei schedule/shift.","inputSchema":{"type":"object","properties":{"event_id":{"type":"string"},"items":{"type":"array","maxItems":50,"items":{"type":"object","properties":{"kind":{"type":"string","enum":["task","cost","income","guest","schedule","shift","tech","location","post"]},"title":{"type":"string","maxLength":200},"note":{"type":"string","maxLength":2000},"amount":{"type":"number"},"at":{"type":"string"},"assignee":{"type":"string","maxLength":120}},"required":["kind","title"]}}},"required":["event_id","items"]}},
    {"name":"list_projects","w":false,"description":"Projekte des Nutzers auflisten.","inputSchema":{"type":"object","properties":{"limit":{"type":"integer","minimum":1,"maximum":200}}}},
    {"name":"create_project","w":true,"description":"Neues Projekt anlegen (z. B. Website, Schule, App, Event, Business).","inputSchema":{"type":"object","properties":{"name":{"type":"string","maxLength":120},"description":{"type":"string","maxLength":4000},"url":{"type":"string","maxLength":500},"kind":{"type":"string","enum":["website","app","event","school","business","personal","ai","other"]}},"required":["name"]}},
    {"name":"list_websites","w":false,"description":"Websites des Nutzers in Nexus (Name, Adresse, Status).","inputSchema":{"type":"object","properties":{}}},
    {"name":"get_website","w":false,"description":"Eine Website lesen (Inhalt/HTML gekürzt bzw. Prüf-Ergebnisse), um Verbesserungen vorzuschlagen.","inputSchema":{"type":"object","properties":{"id":{"type":"string"}},"required":["id"]}},
    {"name":"add_ideas","w":true,"description":"Ideen in den Ideen-Vault des Nutzers legen (max. 50). Jede Idee als Text, optional „Ast > Idee“ zum Einordnen, plus note und tags.","inputSchema":{"type":"object","properties":{"ideas":{"type":"array","maxItems":50,"items":{"anyOf":[{"type":"string","maxLength":300},{"type":"object","properties":{"text":{"type":"string","maxLength":300},"note":{"type":"string","maxLength":4000},"tags":{"type":"array","items":{"type":"string"}}},"required":["text"]}]}}},"required":["ideas"]}},
    {"name":"read_vault","w":false,"description":"Ideen-Vault des Nutzers lesen (Ideen mit Ast, Notiz, Tags, Status).","inputSchema":{"type":"object","properties":{"limit":{"type":"integer","minimum":1,"maximum":500}}}}
  ]$j$::jsonb) t
  where p_write or not (t->>'w')::boolean
$$;

-- Haupteinstieg: Token prüfen, Rate-Limit, Werkzeug ausführen. Gibt jsonb zurück (Fehler als Exception).
create or replace function public.nx_mcp_call(p_token text, p_tool text, p_args jsonb default '{}'::jsonb, p_client text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare l public.nx_mcp_links; adm boolean; a jsonb := coalesce(p_args, '{}'::jsonb); r jsonb; rid uuid; lim int; n int;
  src text := lower(coalesce(substring(p_client from '^[A-Za-z0-9 ._-]{1,40}'), 'ki'));
begin
  if coalesce(p_token, '') !~ '^nxm_[0-9a-f]{48}$' then raise exception 'KI-Link ungültig'; end if;
  select * into l from public.nx_mcp_links where token_hash = public.nx_ai_hash(p_token) for update;
  if l.id is null or l.revoked_at is not null then raise exception 'KI-Link ungültig oder widerrufen'; end if;
  if l.expires_at is not null and l.expires_at < now() then raise exception 'KI-Link abgelaufen – in Nexus › KI-Link einen neuen erzeugen'; end if;
  if exists (select 1 from auth.users u where u.id = l.owner_id and u.banned_until is not null and u.banned_until > now()) then
    raise exception 'Konto gesperrt';
  end if;
  -- Rate-Limit: 120 Aufrufe pro Minute und Link
  if l.win_start < now() - interval '1 minute' then l.win_start := now(); l.win_count := 0; end if;
  if l.win_count >= 120 then raise exception 'Zu viele Aufrufe – bitte eine Minute warten'; end if;
  update public.nx_mcp_links set win_start = l.win_start, win_count = l.win_count + 1, calls = calls + 1,
    last_used_at = now(), last_client = coalesce(left(p_client, 60), last_client) where id = l.id;

  if p_tool = 'tools' then return public.nx_mcp_tools(l.can_write); end if;
  if not exists (select 1 from jsonb_array_elements(public.nx_mcp_tools(true)) t where t->>'name' = p_tool) then
    raise exception 'Unbekanntes Werkzeug: %', p_tool;
  end if;
  if not l.can_write and exists (select 1 from jsonb_array_elements(public.nx_mcp_tools(true)) t where t->>'name' = p_tool and (t->>'w')::boolean) then
    raise exception 'Dieser KI-Link darf nur lesen';
  end if;
  adm := public.nx_mcp_is_admin(l.owner_id);
  -- Für den Rest dieser Anfrage (Transaktion) handelt die Datenbank im Namen des Link-Besitzers: Schutz-Trigger,
  -- die owner_id := auth.uid() setzen oder Limits pro Konto prüfen, greifen damit genau wie in der App.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', l.owner_id, 'role', 'authenticated', 'is_anonymous', false,
    'email', (select u.email from auth.users u where u.id = l.owner_id), 'via', 'nx-mcp')::text, true);
  perform set_config('request.jwt.claim.sub', l.owner_id::text, true);
  lim := greatest(1, least(coalesce((a->>'limit')::int, 50), 500));

  case p_tool
  when 'whoami' then
    return jsonb_build_object('account', (select coalesce(u.email, 'Konto') from auth.users u where u.id = l.owner_id),
      'workspace', case when adm then 'Admin-Bereich (Nexus Control Center)' else 'Eigener Bereich' end,
      'link', l.label, 'can_write', l.can_write, 'expires_at', l.expires_at,
      'app', 'https://jrn1401.github.io/jopml-nexus/');

  when 'list_tasks' then
    if adm then
      return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'note', nullif(note, ''), 'due', due, 'priority', priority, 'done', done, 'project_id', project_id) order by done, due nulls last, created_at desc)
        from (select * from public.cc_tasks where coalesce((a->>'include_done')::boolean, false) or not done order by done, due nulls last limit lim) t), '[]');
    end if;
    return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'note', nullif(note, ''), 'due', due, 'priority', priority, 'done', done) order by done, due nulls last, created_at desc)
      from (select * from public.nx_tasks where owner_id = l.owner_id and (coalesce((a->>'include_done')::boolean, false) or not done) order by done, due nulls last limit lim) t), '[]');

  when 'add_task' then
    if adm then
      insert into public.cc_tasks(title, note, due, priority, project_id)
      values (public.nx_mcp_txt(a, 'title', 200, true), coalesce(public.nx_mcp_txt(a, 'note', 2000), ''), public.nx_mcp_ts(a, 'due'),
              coalesce((a->>'priority')::int, 1), case when (a->>'project_id') ~ '^[0-9a-f-]{36}$' and exists (select 1 from public.cc_projects p where p.id = (a->>'project_id')::uuid) then (a->>'project_id')::uuid end)
      returning id into rid;
    else
      insert into public.nx_tasks(owner_id, title, note, due, priority)
      values (l.owner_id, public.nx_mcp_txt(a, 'title', 300, true), coalesce(public.nx_mcp_txt(a, 'note', 4000), ''), public.nx_mcp_ts(a, 'due'), coalesce((a->>'priority')::int, 1))
      returning id into rid;
    end if;
    return jsonb_build_object('ok', true, 'id', rid);

  when 'complete_task' then
    if coalesce(a->>'id', '') !~ '^[0-9a-f-]{36}$' then raise exception 'id fehlt'; end if;
    if adm then
      update public.cc_tasks set done = coalesce((a->>'done')::boolean, true), done_at = case when coalesce((a->>'done')::boolean, true) then now() end where id = (a->>'id')::uuid;
    else
      update public.nx_tasks set done = coalesce((a->>'done')::boolean, true), done_at = case when coalesce((a->>'done')::boolean, true) then now() end where id = (a->>'id')::uuid and owner_id = l.owner_id;
    end if;
    if not found then raise exception 'Aufgabe nicht gefunden'; end if;
    return jsonb_build_object('ok', true);

  when 'list_events' then
    if adm then
      return coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name, 'event_date', e.event_date, 'location', nullif(e.location, ''), 'status', e.status, 'budget', e.budget, 'expected_guests', e.expected_guests,
        'items', (select count(*) from public.cc_event_items i where i.event_id = e.id)) order by e.event_date nulls last)
        from (select * from public.cc_events order by event_date desc nulls last limit lim) e), '[]');
    end if;
    return coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name, 'event_date', e.event_date, 'location', nullif(e.location, ''), 'status', e.status, 'capacity', e.capacity, 'ticket_price', e.ticket_price, 'budget', e.budget,
      'items', (select count(*) from public.nx_event_items i where i.event_id = e.id)) order by e.event_date nulls last)
      from (select * from public.nx_events where owner_id = l.owner_id order by event_date desc nulls last limit lim) e), '[]');

  when 'get_event' then
    if coalesce(a->>'id', '') !~ '^[0-9a-f-]{36}$' then raise exception 'id fehlt'; end if;
    if adm then
      select to_jsonb(e) - 'metadata' || jsonb_build_object('items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'kind', i.kind, 'title', i.title, 'note', nullif(i.note, ''), 'amount', i.amount, 'at', i.at, 'done', i.done, 'assignee', i.assignee) order by i.kind, i.at nulls last) from public.cc_event_items i where i.event_id = e.id), '[]'))
        into r from public.cc_events e where e.id = (a->>'id')::uuid;
    else
      select to_jsonb(e) - 'owner_id' - 'tickets' || jsonb_build_object('items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'kind', i.kind, 'title', i.title, 'note', nullif(i.note, ''), 'amount', i.amount, 'at', i.at, 'done', i.done, 'assignee', i.assignee) order by i.kind, i.at nulls last) from public.nx_event_items i where i.event_id = e.id), '[]'))
        into r from public.nx_events e where e.id = (a->>'id')::uuid and e.owner_id = l.owner_id;
    end if;
    if r is null then raise exception 'Event nicht gefunden'; end if;
    return r;

  when 'create_event' then
    if coalesce(a->>'status', 'planning') not in ('idea', 'planning', 'confirmed') then raise exception 'status: idea, planning oder confirmed'; end if;
    if adm then
      insert into public.cc_events(name, event_date, location, description, status, budget, expected_guests)
      values (public.nx_mcp_txt(a, 'name', 120, true), public.nx_mcp_ts(a, 'event_date'), coalesce(public.nx_mcp_txt(a, 'location', 300), ''),
              coalesce(public.nx_mcp_txt(a, 'description', 4000), ''), coalesce(a->>'status', 'planning'), (a->>'budget')::numeric, (a->>'capacity')::int)
      returning id into rid;
    else
      insert into public.nx_events(owner_id, name, event_date, location, description, status, capacity, ticket_price, budget)
      values (l.owner_id, public.nx_mcp_txt(a, 'name', 160, true), public.nx_mcp_ts(a, 'event_date'), coalesce(public.nx_mcp_txt(a, 'location', 300), ''),
              coalesce(public.nx_mcp_txt(a, 'description', 8000), ''), coalesce(a->>'status', 'planning'), (a->>'capacity')::int, (a->>'ticket_price')::numeric, (a->>'budget')::numeric)
      returning id into rid;
    end if;
    return jsonb_build_object('ok', true, 'id', rid);

  when 'add_event_items' then
    if coalesce(a->>'event_id', '') !~ '^[0-9a-f-]{36}$' then raise exception 'event_id fehlt'; end if;
    if jsonb_typeof(a->'items') <> 'array' or jsonb_array_length(a->'items') = 0 then raise exception 'items: Liste mit mindestens einem Posten'; end if;
    if jsonb_array_length(a->'items') > 50 then raise exception 'Höchstens 50 Posten pro Aufruf'; end if;
    if adm then
      if not exists (select 1 from public.cc_events where id = (a->>'event_id')::uuid) then raise exception 'Event nicht gefunden'; end if;
      insert into public.cc_event_items(event_id, kind, title, note, amount, at, assignee)
      select (a->>'event_id')::uuid, x->>'kind', public.nx_mcp_txt(x, 'title', 200, true), coalesce(public.nx_mcp_txt(x, 'note', 2000), ''), (x->>'amount')::numeric, public.nx_mcp_ts(x, 'at'), public.nx_mcp_txt(x, 'assignee', 120)
      from jsonb_array_elements(a->'items') x;
    else
      if not exists (select 1 from public.nx_events where id = (a->>'event_id')::uuid and owner_id = l.owner_id) then raise exception 'Event nicht gefunden'; end if;
      insert into public.nx_event_items(event_id, owner_id, kind, title, note, amount, at, assignee)
      select (a->>'event_id')::uuid, l.owner_id, x->>'kind', public.nx_mcp_txt(x, 'title', 200, true), coalesce(public.nx_mcp_txt(x, 'note', 2000), ''), (x->>'amount')::numeric, public.nx_mcp_ts(x, 'at'), public.nx_mcp_txt(x, 'assignee', 120)
      from jsonb_array_elements(a->'items') x;
    end if;
    get diagnostics n = row_count;
    return jsonb_build_object('ok', true, 'added', n);

  when 'list_projects' then
    if adm then
      return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'description', left(description, 300), 'category', category, 'status', status, 'tags', tags) order by pinned desc, updated_at desc)
        from (select * from public.cc_projects order by pinned desc, updated_at desc limit lim) p), '[]');
    end if;
    return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'description', left(description, 300), 'kind', kind, 'status', status, 'url', url) order by pinned desc, updated_at desc)
      from (select * from public.nx_projects where owner_id = l.owner_id order by pinned desc, updated_at desc limit lim) p), '[]');

  when 'create_project' then
    if coalesce(a->>'kind', 'other') not in ('website', 'app', 'event', 'school', 'business', 'personal', 'ai', 'other') then raise exception 'kind ungültig'; end if;
    if a->>'url' is not null and a->>'url' !~* '^https?://' then raise exception 'url muss mit https:// beginnen'; end if;
    if adm then
      insert into public.cc_projects(slug, name, description, category, metadata)
      values (left(trim(both '-' from regexp_replace(lower(public.nx_mcp_txt(a, 'name', 120, true)), '[^a-z0-9]+', '-', 'g')), 50) || '-' || substr(md5(random()::text), 1, 6),
              public.nx_mcp_txt(a, 'name', 120, true), coalesce(public.nx_mcp_txt(a, 'description', 4000), ''),
              case coalesce(a->>'kind', 'other') when 'app' then 'software' when 'personal' then 'personal' else coalesce(a->>'kind', 'other') end,
              jsonb_strip_nulls(jsonb_build_object('url', a->>'url', 'source', 'ki-link')))
      returning id into rid;
    else
      insert into public.nx_projects(owner_id, name, description, kind, url, provider)
      values (l.owner_id, public.nx_mcp_txt(a, 'name', 120, true), coalesce(public.nx_mcp_txt(a, 'description', 4000), ''), coalesce(a->>'kind', 'other'), public.nx_mcp_txt(a, 'url', 500), 'manual')
      returning id into rid;
    end if;
    return jsonb_build_object('ok', true, 'id', rid);

  when 'list_websites' then
    return coalesce((select jsonb_agg(x) from (
      select jsonb_build_object('id', s.id, 'name', s.title, 'type', 'nexus-seite', 'published', s.published, 'views', s.views, 'slug', s.slug) x
        from public.nx_sites s where s.owner_id = l.owner_id
      union all
      select jsonb_build_object('id', w.id, 'name', w.name, 'type', 'eigene-website', 'url', w.url, 'status', w.last_check->>'status')
        from public.cc_web_sites w where w.owner_id = l.owner_id) q), '[]');

  when 'get_website' then
    if coalesce(a->>'id', '') !~ '^[0-9a-f-]{36}$' then raise exception 'id fehlt'; end if;
    select jsonb_build_object('id', s.id, 'name', s.title, 'type', 'nexus-seite', 'template', s.template, 'published', s.published,
        'data', s.data, 'html', left(s.html, 40000), 'html_truncated', char_length(s.html) > 40000)
      into r from public.nx_sites s where s.id = (a->>'id')::uuid and s.owner_id = l.owner_id;
    if r is null then
      select jsonb_build_object('id', w.id, 'name', w.name, 'type', 'eigene-website', 'url', w.url, 'hosts', w.hosts, 'last_check', w.last_check, 'meta', w.meta)
        into r from public.cc_web_sites w where w.id = (a->>'id')::uuid and w.owner_id = l.owner_id;
    end if;
    if r is null then raise exception 'Website nicht gefunden'; end if;
    return r;

  when 'add_ideas' then
    return public.nx_mcp_add_ideas(l.owner_id, a->'ideas', src);

  when 'read_vault' then
    return coalesce((select jsonb_build_object('vault', d.id, 'updated_at', d.updated_at, 'ideas', coalesce((
        select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', e->'customData'->>'mindNode', 'label', e->'customData'->>'mindLabel',
          'parent', e->'customData'->>'mindParent', 'note', e->'customData'->>'mindNote', 'tags', e->'customData'->'mindTags',
          'status', e->'customData'->>'mindStatus', 'created', e->'customData'->>'mindCreated', 'source', e->'customData'->>'mindSource')))
        from (select e from jsonb_array_elements(d.content->'elements') e
               where not coalesce((e->>'isDeleted')::boolean, false) and e->'customData'->>'mindNode' is not null
               limit lim) q), '[]'),
        'pending_inbox', (select count(*) from public.nx_drawings i where i.owner_id = l.owner_id and i.deleted_at is null and i.title like 'Ideen-Eingang%'))
      from public.nx_drawings d where d.owner_id = l.owner_id and d.deleted_at is null and d.title = 'Ideen-Vault'
      order by d.updated_at desc limit 1),
      jsonb_build_object('vault', null, 'ideas', '[]'::jsonb, 'hint', 'Noch kein Ideen-Vault – im Drawing Studio unter #/vault anlegen. add_ideas funktioniert trotzdem.'));
  end case;
end $$;

revoke all on function public.nx_mcp_txt(jsonb, text, int, boolean) from public, anon, authenticated;
revoke all on function public.nx_mcp_ts(jsonb, text) from public, anon, authenticated;
revoke all on function public.nx_mcp_tools(boolean) from public, anon, authenticated;
revoke all on function public.nx_mcp_link_create(text, boolean, int) from public, anon;
revoke all on function public.nx_mcp_links_list() from public, anon;
revoke all on function public.nx_mcp_link_revoke(uuid) from public, anon;
revoke all on function public.nx_mcp_call(text, text, jsonb, text) from public;
grant execute on function public.nx_mcp_link_create(text, boolean, int) to authenticated;
grant execute on function public.nx_mcp_links_list() to authenticated;
grant execute on function public.nx_mcp_link_revoke(uuid) to authenticated;
grant execute on function public.nx_mcp_call(text, text, jsonb, text) to anon, authenticated;
