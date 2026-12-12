-- RLS- und Funktionstests für nx_drawing_studio.sql. Bricht beim ersten Fehler ab (ON_ERROR_STOP).
\set ON_ERROR_STOP 1
\set A '00000000-0000-0000-0000-00000000000a'
\set B '00000000-0000-0000-0000-00000000000b'
\set C '00000000-0000-0000-0000-00000000000c'
\set D1 '11111111-1111-4111-8111-111111111111'

create or replace function pg_temp.as_user(u text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u, ''), false); execute 'set role ' || case when u is null then 'anon' else 'authenticated' end; end $$;
create or replace function pg_temp.check(cond boolean, msg text) returns void language plpgsql as $$
begin if not coalesce(cond, false) then raise exception 'TEST FEHLGESCHLAGEN: %', msg; end if; raise notice 'ok: %', msg; end $$;
grant execute on function pg_temp.as_user(text), pg_temp.check(boolean, text) to anon, authenticated;

-- 1) Alice legt eine Zeichnung an (über nx_draw_save, wie die App)
select pg_temp.as_user(:'A');
select pg_temp.check((public.nx_draw_save(:'D1', 0, 'Plan', '{"type":"nexus-drawing","elements":[]}'::jsonb)->>'rev')::int = 1, 'Anlegen ergibt rev 1');
select pg_temp.check((select count(*) from public.nx_drawings) = 1, 'Alice sieht ihre Zeichnung');
select pg_temp.check((public.nx_draw_save(:'D1', 1, 'Plan 2', '{"type":"nexus-drawing","elements":[1]}'::jsonb)->>'rev')::int = 2, 'Speichern auf aktueller Revision erhöht rev');
select pg_temp.check((public.nx_draw_save(:'D1', 1, 'Alt', '{"type":"nexus-drawing","elements":[]}'::jsonb)->>'conflict')::boolean, 'Älterer Stand erzeugt Konflikt statt Überschreiben');
select pg_temp.check((select title from public.nx_drawings where id = :'D1') = 'Plan 2', 'Konflikt hat nichts überschrieben');
select pg_temp.check((select count(*) from public.nx_drawing_versions where drawing_id = :'D1') >= 1, 'Version angelegt');

-- 2) Bob sieht nichts und kann nichts ändern
reset role; select pg_temp.as_user(:'B');
select pg_temp.check((select count(*) from public.nx_drawings) = 0, 'Bob sieht Alices Zeichnung nicht');
select pg_temp.check((select count(*) from public.nx_drawing_versions) = 0, 'Bob sieht keine Versionen');
update public.nx_drawings set title = 'gehackt' where id = :'D1';
delete from public.nx_drawings where id = :'D1';
do $$ begin perform public.nx_draw_save('11111111-1111-4111-8111-111111111111', 2, 'x', '{}'::jsonb); raise exception 'TEST FEHLGESCHLAGEN: Bob durfte speichern'; exception when insufficient_privilege then raise notice 'ok: Bob darf nicht speichern'; end $$;
do $$ begin perform public.nx_draw_share('11111111-1111-4111-8111-111111111111', 'bob@example.com', 'edit'); raise exception 'TEST FEHLGESCHLAGEN: Bob durfte sich selbst freigeben'; exception when insufficient_privilege then raise notice 'ok: Bob kann sich nicht selbst freigeben'; end $$;
do $$ begin insert into public.nx_drawing_shares values ('11111111-1111-4111-8111-111111111111', '00000000-0000-0000-0000-00000000000b', 'edit'); raise exception 'TEST FEHLGESCHLAGEN: direkte Freigabe'; exception when insufficient_privilege then raise notice 'ok: direkte Freigabe verboten'; end $$;
reset role; select pg_temp.as_user(:'A');
select pg_temp.check((select title from public.nx_drawings where id = :'D1') = 'Plan 2', 'Bobs Update/Delete hatten keine Wirkung');

-- 3) Freigabe an Bob (lesen), dann bearbeiten
select pg_temp.check((public.nx_draw_share(:'D1', 'BOB@example.com', 'view')->>'pending')::boolean = false, 'Alice gibt an Bob frei');
select pg_temp.check((public.nx_draw_share(:'D1', 'niemand@example.com', 'view')->>'ok')::boolean, 'Unbekannte E-Mail verrät nichts');
select pg_temp.check((select count(*) from public.nx_draw_shares(:'D1')) = 1, 'Alice sieht die Freigabe');
reset role; select pg_temp.as_user(:'B');
select pg_temp.check((select count(*) from public.nx_drawings) = 1, 'Bob sieht freigegebene Zeichnung');
select pg_temp.check((select count(*) from public.nx_draw_shares(:'D1')) = 0, 'Bob sieht keine E-Mails anderer');
do $$ begin perform public.nx_draw_save('11111111-1111-4111-8111-111111111111', 2, 'x', '{}'::jsonb); raise exception 'TEST FEHLGESCHLAGEN: Leser durfte speichern'; exception when insufficient_privilege then raise notice 'ok: Leserecht erlaubt kein Speichern'; end $$;
reset role; select pg_temp.as_user(:'A');
select public.nx_draw_share(:'D1', 'bob@example.com', 'edit');
reset role; select pg_temp.as_user(:'B');
select pg_temp.check((public.nx_draw_save(:'D1', 2, 'Von Bob', '{"type":"nexus-drawing","elements":[2]}'::jsonb)->>'rev')::int = 3, 'Bearbeiter kann speichern');
select pg_temp.check((select owner_id from public.nx_drawings where id = :'D1') = :'A', 'Eigentum bleibt bei Alice');
-- Carol sieht weiterhin nichts
reset role; select pg_temp.as_user(:'C');
select pg_temp.check((select count(*) from public.nx_drawings) = 0, 'Carol sieht nichts');

-- 4) Eigentum/Token-Spalten lassen sich nicht direkt manipulieren
reset role; select pg_temp.as_user(:'A');
update public.nx_drawings set owner_id = :'B', share_token = repeat('a', 32), rev = 999 where id = :'D1';
select pg_temp.check((select owner_id = :'A' and share_token is null and rev = 3 from public.nx_drawings where id = :'D1'), 'owner_id, share_token, rev geschützt');

-- 4b) Supabase-Standardrechte wirken nicht durch (TRUNCATE prüft kein RLS)
do $$ begin truncate public.nx_drawings cascade; raise exception 'TEST FEHLGESCHLAGEN: truncate erlaubt'; exception when insufficient_privilege then raise notice 'ok: TRUNCATE verboten'; end $$;
do $$ begin truncate public.nx_drawing_versions; raise exception 'TEST FEHLGESCHLAGEN: truncate Versionen'; exception when insufficient_privilege then raise notice 'ok: TRUNCATE Versionen verboten'; end $$;
do $$ begin insert into public.nx_drawing_versions (drawing_id, rev, title, content) values ('11111111-1111-4111-8111-111111111111', 1, 'x', '{}'); raise exception 'TEST FEHLGESCHLAGEN: Version direkt angelegt'; exception when insufficient_privilege then raise notice 'ok: Versionen nicht direkt schreibbar'; end $$;
do $$ begin insert into public.nx_draw_tokens (name, token_hash, prefix) values ('x', 'y', 'z'); raise exception 'TEST FEHLGESCHLAGEN: Schlüssel direkt angelegt'; exception when insufficient_privilege then raise notice 'ok: Schlüssel nicht direkt anlegbar'; end $$;
do $$ begin perform public.nx_draw_save_as('00000000-0000-0000-0000-00000000000a', gen_random_uuid(), 0, 'x', '{}'::jsonb); raise exception 'TEST FEHLGESCHLAGEN: save_as aufrufbar'; exception when insufficient_privilege then raise notice 'ok: interne Speicherfunktion gesperrt'; end $$;

-- 5) Öffentlicher Link
select pg_temp.check(length(public.nx_draw_set_link(:'D1', true)) = 32, 'Link erstellt');
create temp table tok as select share_token from public.nx_drawings where id = :'D1';
grant select on tok to anon, authenticated;
reset role; select pg_temp.as_user(null);
select pg_temp.check((select public.nx_draw_public(share_token)->>'title' from tok) = 'Von Bob', 'Link liefert Zeichnung ohne Anmeldung');
select pg_temp.check(public.nx_draw_public('00000000000000000000000000000000') is null, 'Falscher Link liefert nichts');
do $$ begin perform count(*) from public.nx_drawings; raise exception 'TEST FEHLGESCHLAGEN: anon liest Tabelle'; exception when insufficient_privilege then raise notice 'ok: anon hat keinen Tabellenzugriff'; end $$;
do $$ begin perform public.nx_draw_save('11111111-1111-4111-8111-111111111111', 3, 'x', '{}'::jsonb); raise exception 'TEST FEHLGESCHLAGEN: anon speichert'; exception when insufficient_privilege then raise notice 'ok: anon darf nicht speichern'; end $$;

-- 6) Zugangsschlüssel
reset role; select pg_temp.as_user(:'A');
create temp table keys (scope text, token text);
grant select, insert on keys to anon, authenticated;
insert into keys select 'read', public.nx_draw_token_create('Claude lesen', array['read'])->>'token';
insert into keys select 'write', public.nx_draw_token_create('Desktop', array['read','write'])->>'token';
select pg_temp.check((select count(*) from public.nx_draw_tokens) = 2, 'Schlüssel angelegt');
do $$ begin perform token_hash from public.nx_draw_tokens; raise exception 'TEST FEHLGESCHLAGEN: Hash lesbar'; exception when insufficient_privilege then raise notice 'ok: token_hash nicht lesbar'; end $$;
reset role; select pg_temp.as_user(null);
select pg_temp.check(jsonb_array_length(public.nx_draw_api((select token from keys where scope='read'), 'list')) = 1, 'Lese-Schlüssel listet');
select pg_temp.check((public.nx_draw_api((select token from keys where scope='read'), 'get', jsonb_build_object('id', '11111111-1111-4111-8111-111111111111'))->>'title') = 'Von Bob', 'Lese-Schlüssel liest');
do $$ begin perform public.nx_draw_api((select token from keys where scope='read'), 'create', '{"title":"x","content":{}}'); raise exception 'TEST FEHLGESCHLAGEN: Lese-Schlüssel schreibt'; exception when insufficient_privilege then raise notice 'ok: Lese-Schlüssel darf nicht schreiben'; end $$;
select pg_temp.check((public.nx_draw_api((select token from keys where scope='write'), 'create', '{"title":"Von Claude","content":{"type":"nexus-drawing","elements":[]}}')->>'ok')::boolean, 'Schreib-Schlüssel legt an');
select pg_temp.check((public.nx_draw_api((select token from keys where scope='write'), 'save', '{"id":"11111111-1111-4111-8111-111111111111","base_rev":1,"title":"alt","content":{}}')->>'conflict')::boolean, 'API respektiert Revisionen');
do $$ begin perform public.nx_draw_api('nxd_' || repeat('0', 48), 'list'); raise exception 'TEST FEHLGESCHLAGEN: falscher Schlüssel'; exception when invalid_authorization_specification then raise notice 'ok: falscher Schlüssel abgelehnt'; end $$;
do $$ begin perform public.nx_draw_api((select token from keys where scope='write'), 'delete', '{}'); raise exception 'TEST FEHLGESCHLAGEN: delete'; exception when invalid_parameter_value then raise notice 'ok: keine Lösch-Aktion'; end $$;
reset role; select pg_temp.as_user(:'A');
select public.nx_draw_token_revoke((select id from public.nx_draw_tokens where name = 'Claude lesen'));
reset role; select pg_temp.as_user(null);
do $$ begin perform public.nx_draw_api((select token from keys where scope='read'), 'list'); raise exception 'TEST FEHLGESCHLAGEN: widerrufener Schlüssel'; exception when invalid_authorization_specification then raise notice 'ok: widerrufener Schlüssel abgelehnt'; end $$;
-- Bob-Schlüssel sieht nur Bobs Zugriff
reset role; select pg_temp.as_user(:'C');
insert into keys select 'carol', public.nx_draw_token_create('Carol', array['read'])->>'token';
reset role; select pg_temp.as_user(null);
select pg_temp.check(jsonb_array_length(public.nx_draw_api((select token from keys where scope='carol'), 'list')) = 0, 'Carols Schlüssel sieht keine fremden Zeichnungen');
do $$ begin perform public.nx_draw_api((select token from keys where scope='carol'), 'get', '{"id":"11111111-1111-4111-8111-111111111111"}'); raise exception 'TEST FEHLGESCHLAGEN: Carol liest fremd'; exception when no_data_found then raise notice 'ok: fremde Zeichnung nicht lesbar'; end $$;

-- 7) Versionen und Wiederherstellung, Bibliothek
reset role; select pg_temp.as_user(:'A');
select pg_temp.check((public.nx_draw_save(:'D1', (select rev from public.nx_drawings where id = :'D1'), 'Manuell', '{"type":"nexus-drawing","elements":[3]}'::jsonb, null, null, null, 1, 'manual')->>'ok')::boolean, 'Manuelles Speichern');
select pg_temp.check((select count(*) from public.nx_drawing_versions where drawing_id = :'D1' and reason = 'manual') = 1, 'Manuelle Version');
select pg_temp.check((public.nx_draw_restore((select min(id) from public.nx_drawing_versions where drawing_id = :'D1'))->>'ok')::boolean, 'Wiederherstellen');
select pg_temp.check((select title from public.nx_drawings where id = :'D1') = 'Plan', 'Alter Stand wiederhergestellt');
insert into public.nx_draw_library (items) values ('[{"id":"x"}]');
reset role; select pg_temp.as_user(:'B');
select pg_temp.check((select count(*) from public.nx_draw_library) = 0, 'Bibliothek privat');
reset role;
\echo 'ALLE DATENBANK-TESTS BESTANDEN'
