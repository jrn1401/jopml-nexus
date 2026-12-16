-- Tests für nx_mcp_links.sql (persönlicher KI-Link). Lokal: bash supabase/tests/run.sh
\set ON_ERROR_STOP 1
\set admin '''00000000-0000-0000-0000-0000000000a1'''
\set u1 '''00000000-0000-0000-0000-0000000000b1'''
\set u2 '''00000000-0000-0000-0000-0000000000b2'''
\set anon_u '''00000000-0000-0000-0000-0000000000c1'''

create or replace function pg_temp.expect_error(sql text, needle text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then
    if position(needle in sqlerrm) = 0 then raise exception 'Falscher Fehler für %: % (erwartet: %)', sql, sqlerrm, needle; end if;
    return;
  end;
  raise exception 'Kein Fehler für: % (erwartet: %)', sql, needle;
end $$;
create temp table m(k text primary key, v text);
grant all on m to anon, authenticated;
grant execute on all functions in schema pg_temp to anon, authenticated;

-- 1) Links erzeugen: angemeldet ja, Gast/anon nein; Klartext nicht gespeichert
set role authenticated;
select set_config('test.uid', :u1, false);
insert into m select 'u1', public.nx_mcp_link_create('ChatGPT', true, 30)->>'token';
insert into m select 'u1ro', public.nx_mcp_link_create('Nur lesen', false, 30)->>'token';
select set_config('test.uid', :u2, false);
insert into m select 'u2', public.nx_mcp_link_create('Gemini')->>'token';
select set_config('test.uid', :admin, false);
insert into m select 'adm', public.nx_mcp_link_create('Claude')->>'token';
select set_config('test.uid', :anon_u, false);
select pg_temp.expect_error('select public.nx_mcp_link_create()', 'Gastkonten');
do $$ begin if (select count(*) from m where v ~ '^nxm_[0-9a-f]{48}$') <> 4 then raise exception 'Format'; end if; end $$;
reset role;
do $$ begin if exists (select 1 from public.nx_mcp_links where token_hash in (select v from m) or prefix in (select v from m)) then raise exception 'Klartext gespeichert'; end if; end $$;
set role anon;
select pg_temp.expect_error('select public.nx_mcp_link_create()', 'permission denied');
select pg_temp.expect_error('select * from public.nx_mcp_links', 'permission denied');
reset role;
set role authenticated;
select pg_temp.expect_error('select * from public.nx_mcp_links', 'permission denied');
reset role;

-- 2) Werkzeuge: Lese-Link sieht keine Schreibwerkzeuge
set role anon;
do $$ declare a jsonb; r jsonb; begin
  a := public.nx_mcp_call((select v from m where k='u1'), 'tools');
  r := public.nx_mcp_call((select v from m where k='u1ro'), 'tools');
  if jsonb_array_length(a) <> 14 then raise exception 'tools: %', jsonb_array_length(a); end if;
  if exists (select 1 from jsonb_array_elements(r) t where (t->>'w')::boolean) then raise exception 'ro sieht Schreibwerkzeuge'; end if;
end $$;
select pg_temp.expect_error(format('select public.nx_mcp_call(%L, ''add_task'', ''{"title":"x"}'')', (select v from m where k='u1ro')), 'nur lesen');
select pg_temp.expect_error('select public.nx_mcp_call(''nxm_kaputt'', ''whoami'')', 'ungültig');
select pg_temp.expect_error(format('select public.nx_mcp_call(%L, ''drop_all'')', (select v from m where k='u1')), 'Unbekanntes Werkzeug');

-- 3) Nutzer schreibt in SEINE nx_*-Daten, sieht fremde nicht
do $$ declare t1 text := (select v from m where k='u1'); t2 text := (select v from m where k='u2'); r jsonb; ev uuid; tid uuid; begin
  r := public.nx_mcp_call(t1, 'whoami', '{}', 'ChatGPT');
  if r->>'workspace' <> 'Eigener Bereich' or r->>'account' <> 'user@x' then raise exception 'whoami %', r; end if;
  tid := (public.nx_mcp_call(t1, 'add_task', '{"title":"Flyer drucken","due":"2026-12-20","priority":2}')->>'id')::uuid;
  if jsonb_array_length(public.nx_mcp_call(t1, 'list_tasks')) <> 1 then raise exception 'list u1'; end if;
  if jsonb_array_length(public.nx_mcp_call(t2, 'list_tasks')) <> 0 then raise exception 'u2 sieht u1'; end if;
  begin perform public.nx_mcp_call(t2, 'complete_task', jsonb_build_object('id', tid)); raise exception 'fremd erledigt';
  exception when others then if sqlerrm not like '%nicht gefunden%' then raise; end if; end;
  perform public.nx_mcp_call(t1, 'complete_task', jsonb_build_object('id', tid));
  if jsonb_array_length(public.nx_mcp_call(t1, 'list_tasks')) <> 0 then raise exception 'erledigt noch offen'; end if;
  ev := (public.nx_mcp_call(t1, 'create_event', '{"name":"Techno Night","event_date":"2027-03-06T22:00:00+01:00","location":"Potsdam","capacity":200,"ticket_price":12}')->>'id')::uuid;
  insert into m values ('ev', ev::text);
  r := public.nx_mcp_call(t1, 'add_event_items', jsonb_build_object('event_id', ev, 'items', '[{"kind":"cost","title":"DJ","amount":300},{"kind":"schedule","title":"Einlass","at":"2027-03-06T22:00:00+01:00"},{"kind":"task","title":"Security buchen"}]'::jsonb));
  if (r->>'added')::int <> 3 then raise exception 'items %', r; end if;
  if jsonb_array_length(public.nx_mcp_call(t1, 'get_event', jsonb_build_object('id', ev))->'items') <> 3 then raise exception 'get_event'; end if;
  begin perform public.nx_mcp_call(t2, 'add_event_items', jsonb_build_object('event_id', ev, 'items', '[{"kind":"task","title":"x"}]'::jsonb)); raise exception 'fremdes Event';
  exception when others then if sqlerrm not like '%nicht gefunden%' then raise; end if; end;
  perform public.nx_mcp_call(t1, 'create_project', '{"name":"Meine Website","kind":"website","url":"https://example.org"}');
  if public.nx_mcp_call(t1, 'list_projects')->0->>'kind' <> 'website' then raise exception 'projekt'; end if;
end $$;
select pg_temp.expect_error(format('select public.nx_mcp_call(%L, ''add_event_items'', %L)', (select v from m where k='u1'),
  jsonb_build_object('event_id', (select v from m where k='ev'), 'items', '[{"kind":"bombe","title":"x"}]'::jsonb)), 'check constraint');
select pg_temp.expect_error(format('select public.nx_mcp_call(%L, ''add_task'', ''{"title":"x","due":"morgen"}'')', (select v from m where k='u1')), 'Datum');
select pg_temp.expect_error(format('select public.nx_mcp_call(%L, ''create_project'', ''{"name":"x","url":"javascript:alert(1)"}'')', (select v from m where k='u1')), 'https://');

-- 4) Websites lesen (nur eigene)
reset role;
do $$ begin if exists (select 1 from public.nx_tasks where owner_id <> '00000000-0000-0000-0000-0000000000b1') or (select count(*) from public.nx_event_items where owner_id = '00000000-0000-0000-0000-0000000000b1') <> 3 then raise exception 'owner'; end if; end $$;
insert into public.nx_sites(owner_id, slug, title, html) values ('00000000-0000-0000-0000-0000000000b1', 'mein', 'Meine Seite', '<h1>Hallo</h1>');
insert into public.nx_sites(owner_id, slug, title, html) values ('00000000-0000-0000-0000-0000000000b2', 'fremd', 'Fremd', '<h1>Geheim</h1>');
insert into m select 'fremd', id::text from public.nx_sites where slug = 'fremd';
set role anon;
do $$ declare t1 text := (select v from m where k='u1'); l jsonb; begin
  l := public.nx_mcp_call(t1, 'list_websites');
  if jsonb_array_length(l) <> 1 then raise exception 'sites %', l; end if;
  if public.nx_mcp_call(t1, 'get_website', jsonb_build_object('id', l->0->>'id'))->>'html' <> '<h1>Hallo</h1>' then raise exception 'html'; end if;
  begin perform public.nx_mcp_call(t1, 'get_website', jsonb_build_object('id', (select v from m where k='fremd')::uuid)); raise exception 'fremde Seite';
  exception when others then if sqlerrm not like '%nicht gefunden%' then raise; end if; end;
end $$;

-- 5) Ideen → „Ideen-Eingang …“-Zeichnung des Besitzers; read_vault liest den Vault
do $$ declare t1 text := (select v from m where k='u1'); r jsonb; d record; begin
  r := public.nx_mcp_call(t1, 'add_ideas', '{"ideas":["Business > Spenden-Seite","",{"text":"Community-Knoten","note":"PCs teilen","tags":["ki-netz"]}]}', 'ChatGPT');
  if (r->>'ideas')::int <> 2 then raise exception 'ideas %', r; end if;
end $$;
reset role;
do $$ declare d record; begin
  select * into d from public.nx_drawings where title like 'Ideen-Eingang%';
  if d.owner_id <> '00000000-0000-0000-0000-0000000000b1' or d.element_count <> 2 then raise exception 'eingang %', d; end if;
  if d.content->'elements'->0->>'text' <> 'Business > Spenden-Seite' or d.content->'elements'->1->'customData'->>'ideaSource' <> 'chatgpt' then raise exception 'inhalt %', d.content; end if;
  if d.content->'elements'->1->'customData'->'ideaTags'->>0 <> 'ki-netz' then raise exception 'tags'; end if;
  insert into public.nx_drawings(owner_id, title, content) values ('00000000-0000-0000-0000-0000000000b1', 'Ideen-Vault',
    '{"elements":[{"type":"text","isDeleted":false,"customData":{"mindmap":true,"mindNode":"n1","mindLabel":"Spenden","mindParent":null,"mindStatus":"neu"}},{"type":"text","isDeleted":true,"customData":{"mindNode":"n2","mindLabel":"weg"}}]}');
end $$;
set role anon;
do $$ declare r jsonb; begin
  r := public.nx_mcp_call((select v from m where k='u1'), 'read_vault');
  if jsonb_array_length(r->'ideas') <> 1 or r->'ideas'->0->>'label' <> 'Spenden' or (r->>'pending_inbox')::int <> 1 then raise exception 'vault %', r; end if;
  r := public.nx_mcp_call((select v from m where k='u2'), 'read_vault');
  if r->>'vault' is not null then raise exception 'u2 sieht vault'; end if;
end $$;
select pg_temp.expect_error(format('select public.nx_mcp_call(%L, ''add_ideas'', ''{"ideas":[]}'')', (select v from m where k='u1')), 'mindestens');

-- 6) Admin arbeitet auf cc_*-Daten
do $$ declare t text := (select v from m where k='adm'); ev uuid; begin
  if public.nx_mcp_call(t, 'whoami')->>'workspace' not like 'Admin%' then raise exception 'admin whoami'; end if;
  perform public.nx_mcp_call(t, 'add_task', '{"title":"Admin-Aufgabe"}');
  ev := (public.nx_mcp_call(t, 'create_event', '{"name":"Rave","capacity":220,"budget":1500}')->>'id')::uuid;
  perform public.nx_mcp_call(t, 'add_event_items', jsonb_build_object('event_id', ev, 'items', '[{"kind":"income","title":"Tickets","amount":2000}]'::jsonb));
  perform public.nx_mcp_call(t, 'create_project', '{"name":"Ünïcode Projekt!","kind":"app"}');
end $$;
reset role;
do $$ begin
  if (select count(*) from public.cc_tasks) <> 1 or (select count(*) from public.cc_event_items) <> 1 then raise exception 'cc'; end if;
  if (select category from public.cc_projects) <> 'software' or (select slug from public.cc_projects) !~ '^[a-z0-9][a-z0-9-]{1,62}$' then raise exception 'cc_projects'; end if;
  if (select count(*) from public.nx_tasks where title = 'Admin-Aufgabe') <> 0 then raise exception 'admin in nx'; end if;
end $$;

-- 7) Rate-Limit, Widerruf, Ablauf, Liste
update public.nx_mcp_links set win_count = 120, win_start = now() where label = 'Gemini';
set role anon;
select pg_temp.expect_error(format('select public.nx_mcp_call(%L, ''whoami'')', (select v from m where k='u2')), 'Zu viele');
reset role;
update public.nx_mcp_links set win_start = now() - interval '2 minutes' where label = 'Gemini';
set role anon;
select public.nx_mcp_call((select v from m where k='u2'), 'whoami');
set role authenticated;
select set_config('test.uid', :u1, false);
do $$ declare l jsonb := public.nx_mcp_links_list(); begin
  if jsonb_array_length(l) <> 2 or l::text like '%token_hash%' then raise exception 'liste %', l; end if;
  if (select (e->>'calls')::int from jsonb_array_elements(l) e where e->>'label' = 'ChatGPT') < 5 then raise exception 'calls'; end if;
  if (select e->>'last_client' from jsonb_array_elements(l) e where e->>'label' = 'ChatGPT') is null then raise exception 'client'; end if;
end $$;
select set_config('test.uid', :u2, false);
select set_config('test.uid', :u1, false);
select public.nx_mcp_link_revoke((select (e->>'id')::uuid from jsonb_array_elements(public.nx_mcp_links_list()) e where e->>'label' = 'ChatGPT'));
select set_config('test.uid', :u2, false);
do $$ begin if public.nx_mcp_link_revoke((select (e->>'id')::uuid from jsonb_array_elements(public.nx_mcp_links_list()) e where e->>'label' = 'Gemini') ) is not true then raise exception 'eigener widerruf'; end if; end $$;
set role anon;
select pg_temp.expect_error(format('select public.nx_mcp_call(%L, ''whoami'')', (select v from m where k='u1')), 'widerrufen');
reset role;
update public.nx_mcp_links set expires_at = now() - interval '1 day' where label = 'Nur lesen';
set role anon;
select pg_temp.expect_error(format('select public.nx_mcp_call(%L, ''whoami'')', (select v from m where k='u1ro')), 'abgelaufen');
reset role;
\echo 'nx_mcp_links: alle Tests grün'
