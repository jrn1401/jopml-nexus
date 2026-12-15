-- Tests für nx_ai_net.sql (lokal: bash supabase/tests/run.sh). Jeder Block bricht bei einem Fehler ab.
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
create temp table t(k text primary key, v text);
grant all on t to anon, authenticated;
grant execute on all functions in schema pg_temp to anon, authenticated;

-- 1) Nur Admins erzeugen Zugangsschlüssel
set role authenticated;
select set_config('test.uid', :u1, false);
select pg_temp.expect_error('select public.nx_ai_admin_invite_create(''x'')', 'Nur für Admins');
select set_config('test.uid', :admin, false);
insert into t select 'inv1', public.nx_ai_admin_invite_create('Für Lisa', 14)->>'code';
insert into t select 'inv2', public.nx_ai_admin_invite_create('Für Max', 14)->>'code';
do $$ begin if (select v from t where k='inv1') !~ '^nxz_[0-9a-f]{48}$' then raise exception 'Format'; end if; end $$;
reset role;
do $$ begin if exists (select 1 from public.nx_ai_invites where code_hash in (select v from t)) then raise exception 'Klartext gespeichert'; end if; end $$;

-- 2) Tabellen sind von außen nicht direkt lesbar/schreibbar
set role authenticated;
select pg_temp.expect_error('select * from public.nx_ai_invites', 'permission denied');
select pg_temp.expect_error('insert into public.nx_ai_members(user_id) values (auth.uid())', 'permission denied');
select pg_temp.expect_error('update public.nx_ai_jobs set status = ''done''', 'permission denied');

-- 3) Anonyme Konten dürfen nicht einlösen
select set_config('test.uid', :anon_u, false);
select pg_temp.expect_error(format('select public.nx_ai_redeem(%L)', (select v from t where k='inv1')), 'Bitte mit Google anmelden');

-- 4) Einlösen: einmalig und an das Konto gebunden
select set_config('test.uid', :u1, false);
select pg_temp.expect_error('select public.nx_ai_submit(''chat'',''qwen3.5:4b'',''{"messages":[]}'')', 'Noch nicht freigeschaltet');
do $$ begin if (public.nx_ai_redeem((select v from t where k='inv1'))->>'ok') <> 'true' then raise exception 'Einlösen fehlgeschlagen'; end if; end $$;
do $$ begin if (public.nx_ai_redeem((select v from t where k='inv2'))->>'already') <> 'true' then raise exception 'Zweiter Schlüssel darf nicht verbraucht werden'; end if; end $$;
select set_config('test.uid', :u2, false);
do $$ begin if (public.nx_ai_redeem((select v from t where k='inv1'))->>'error') not like '%schon benutzt%' then raise exception 'Doppelt eingelöst'; end if; end $$;
-- 5) Brute-Force-Bremse: nach 5 Fehlversuchen/Stunde Sperre (auch für gültige Schlüssel)
do $$ begin
  if (public.nx_ai_redeem('nxz_' || repeat('0', 48))->>'ok') <> 'false' then raise exception 'falscher Schlüssel'; end if;
  perform public.nx_ai_redeem('falsch'); perform public.nx_ai_redeem('falsch'); perform public.nx_ai_redeem('falsch');
end $$;
select pg_temp.expect_error(format('select public.nx_ai_redeem(%L)', (select v from t where k='inv2')), 'Zu viele Versuche');
reset role; delete from public.nx_ai_redeem_attempts; set role authenticated;
do $$ begin if (public.nx_ai_redeem((select v from t where k='inv2'))->>'ok') <> 'true' then raise exception 'u2 einlösen'; end if; end $$;
reset role;
do $$ begin if (select count(*) from public.nx_ai_members) <> 2 then raise exception 'Mitglieder'; end if;
  if (select redeemed_by from public.nx_ai_invites where label='Für Lisa') <> '00000000-0000-0000-0000-0000000000b1' then raise exception 'Bindung'; end if; end $$;

-- 6) Rechenknoten anlegen (nur Admin), Token-Format
set role authenticated;
select set_config('test.uid', :admin, false);
insert into t select 'pc', public.nx_ai_admin_worker_create('JARON-DESKTOP2', 'pc', '{chat,generate,embed}', 1)->>'token';
insert into t select 'oracle', public.nx_ai_admin_worker_create('oracle-tresor', 'oracle', '{chat,generate,archive}', 2)->>'token';
select pg_temp.expect_error('select public.nx_ai_admin_worker_create(''x'',''pc'',''{shell}'')', 'Aufgabenarten ungültig');

-- 7) Anfragen stellen: Prüfungen
select set_config('test.uid', :u1, false);
select pg_temp.expect_error('select public.nx_ai_submit(''shell'',''x'',''{}'')', 'Unbekannte Aufgabenart');
select pg_temp.expect_error('select public.nx_ai_submit(''chat'',''Bad Model!'',''{}'')', 'Modellname ungültig');
select pg_temp.expect_error(format('select public.nx_ai_submit(''chat'',''qwen3.5:9b'',%L)', jsonb_build_object('p', repeat('x', 70000))), '64 KB');
insert into t select 'j_big', public.nx_ai_submit('chat', 'qwen3.5:9b', '{"messages":[{"role":"user","content":"Hallo"}]}');
insert into t select 'j_small', public.nx_ai_submit('generate', 'qwen3.5:4b', '{"prompt":"Kurz"}', 3);

-- 8) Knoten: anon mit Token; falsches Token abgelehnt
set role anon;
select pg_temp.expect_error('select public.nx_ai_worker_claim(''nxw_'' || repeat(''a'', 48))', 'Token ungültig');
select pg_temp.expect_error('select public.nx_ai_submit(''chat'',''x'',''{}'')', 'permission denied');
select public.nx_ai_worker_hello((select v from t where k='pc'), '{qwen3.5:9b,qwen3.5:4b,"BAD MODEL"}', '{"gpu":"GTX 1060"}');
select public.nx_ai_worker_hello((select v from t where k='oracle'), '{qwen3.5:4b}', '{}');
-- Oracle hat kein 9b → bekommt die kleine Anfrage (Priorität 3), PC danach die große
do $$ declare c jsonb; begin
  c := public.nx_ai_worker_claim((select v from t where k='oracle'));
  if c->>'id' <> (select v from t where k='j_small') then raise exception 'Oracle claim falsch: %', c; end if;
  if c ? 'user_id' and c->>'user_id' is not null then raise exception 'user_id darf nur bei restore mitkommen'; end if;
  if public.nx_ai_worker_claim((select v from t where k='oracle')) is not null then raise exception 'Oracle darf 9b nicht bekommen'; end if;
  c := public.nx_ai_worker_claim((select v from t where k='pc'));
  if c->>'id' <> (select v from t where k='j_big') then raise exception 'PC claim falsch: %', c; end if;
  -- max_parallel = 1
  if public.nx_ai_worker_claim((select v from t where k='pc')) is not null then raise exception 'max_parallel'; end if;
end $$;
reset role;
do $$ begin if (select models from public.nx_ai_workers where name='JARON-DESKTOP2') <> '{qwen3.5:4b,qwen3.5:9b}' then raise exception 'Modellfilter'; end if; end $$;

-- 9) Fortschritt nur vom eigenen Knoten; Ergebnis; Abbruch durch Nutzer
set role anon;
do $$ begin
  if public.nx_ai_worker_progress((select v from t where k='oracle'), (select v from t where k='j_big')::uuid, 'fremd') then raise exception 'fremder Knoten'; end if;
  if not public.nx_ai_worker_progress((select v from t where k='pc'), (select v from t where k='j_big')::uuid, 'Hal') then raise exception 'progress'; end if;
  if not public.nx_ai_worker_finish((select v from t where k='oracle'), (select v from t where k='j_small')::uuid, true, '{"text":"Ok"}') then raise exception 'finish'; end if;
  if public.nx_ai_worker_finish((select v from t where k='oracle'), (select v from t where k='j_small')::uuid, true, '{"text":"doppelt"}') then raise exception 'doppelt'; end if;
end $$;
set role authenticated;
select set_config('test.uid', :u1, false);
select public.nx_ai_cancel((select v from t where k='j_big')::uuid);
-- Nutzer liest eigene Aufgaben (RLS), andere nicht
do $$ begin
  if (select count(*) from public.nx_ai_jobs) <> 2 then raise exception 'RLS eigene'; end if;
  if (select result->>'text' from public.nx_ai_jobs where id = (select v from t where k='j_small')::uuid) <> 'Ok' then raise exception 'Ergebnis'; end if;
end $$;
select pg_temp.expect_error('select worker_id from public.nx_ai_jobs', 'permission denied');
select set_config('test.uid', :u2, false);
do $$ begin if (select count(*) from public.nx_ai_jobs) <> 0 then raise exception 'RLS fremd'; end if; end $$;
set role anon;
do $$ begin
  if public.nx_ai_worker_progress((select v from t where k='pc'), (select v from t where k='j_big')::uuid, 'x') then raise exception 'abgebrochen muss false liefern'; end if;
end $$;

-- 10) Lease abgelaufen → zurück in die Warteschlange, nach 3 Versuchen failed
set role authenticated;
select set_config('test.uid', :u2, false);
insert into t select 'j_lease', public.nx_ai_submit('chat', 'qwen3.5:4b', '{"messages":[]}');
reset role;
do $$ declare i int; begin
  for i in 1..3 loop
    perform public.nx_ai_worker_claim((select v from t where k='pc'));
    update public.nx_ai_jobs set lease_until = now() - interval '1 second' where id = (select v from t where k='j_lease')::uuid;
  end loop;
  perform public.nx_ai_requeue_expired();
  if (select status from public.nx_ai_jobs where id = (select v from t where k='j_lease')::uuid) <> 'failed' then raise exception 'Lease/Versuche'; end if;
end $$;

-- 11) Tresor: Archiv abholen, bestätigen → Inhalt gelöscht; restore nur für Eigentümer
set role anon;
select pg_temp.expect_error(format('select public.nx_ai_worker_archive_pull(%L)', (select v from t where k='pc')), 'nicht archivieren');
do $$ declare a jsonb; begin
  a := public.nx_ai_worker_archive_pull((select v from t where k='oracle'));
  if jsonb_array_length(a) <> 2 then raise exception 'archive_pull: %', jsonb_array_length(a); end if;  -- done + failed, abgebrochene nicht
  if public.nx_ai_worker_archive_ack((select v from t where k='oracle'),
       (select jsonb_agg(jsonb_build_object('id', e->>'id', 'ref', 'vault/' || (e->>'id'))) from jsonb_array_elements(a) e)) <> 2 then raise exception 'ack'; end if;
end $$;
reset role;
do $$ begin if exists (select 1 from public.nx_ai_jobs where archived_at is not null and (input is not null or result is not null)) then raise exception 'Inhalt nicht gelöscht'; end if; end $$;
set role authenticated;
select set_config('test.uid', :u2, false);
select pg_temp.expect_error(format('select public.nx_ai_restore(%L)', (select v from t where k='j_small')), 'Kein archivierter Eintrag');
select set_config('test.uid', :u1, false);
insert into t select 'j_restore', public.nx_ai_restore((select v from t where k='j_small')::uuid);
set role anon;
do $$ declare c jsonb; begin
  if public.nx_ai_worker_claim((select v from t where k='pc')) is not null then raise exception 'PC darf restore nicht'; end if;
  c := public.nx_ai_worker_claim((select v from t where k='oracle'));
  if c->>'kind' <> 'restore' or c->>'user_id' <> '00000000-0000-0000-0000-0000000000b1' then raise exception 'restore claim: %', c; end if;
  perform public.nx_ai_worker_finish((select v from t where k='oracle'), (c->>'id')::uuid, true, '{"text":"Ok"}');
  if jsonb_array_length(public.nx_ai_worker_archive_pull((select v from t where k='oracle'))) <> 0 then raise exception 'restore nicht erneut archivieren'; end if;
end $$;

-- 12) Sperren: offene Aufgaben abgebrochen, keine neuen
set role authenticated;
select set_config('test.uid', :u1, false);
insert into t select 'j_block', public.nx_ai_submit('chat', 'qwen3.5:4b', '{"messages":[]}');
select set_config('test.uid', :admin, false);
select public.nx_ai_admin_member_set(:u1::uuid, true, null);
do $$ declare o jsonb := public.nx_ai_admin_overview(); begin
  if jsonb_array_length(o->'members') <> 2 or jsonb_array_length(o->'workers') <> 2 then raise exception 'overview: %', o; end if;
  if (o->'invites'->0) ? 'code_hash' then raise exception 'Hash in Übersicht'; end if;
end $$;
select set_config('test.uid', :u1, false);
select pg_temp.expect_error('select public.nx_ai_submit(''chat'',''qwen3.5:4b'',''{}'')', 'gesperrt');
do $$ begin if (select status from public.nx_ai_jobs where id = (select v from t where k='j_block')::uuid) <> 'cancelled' then raise exception 'block cancel'; end if; end $$;

-- 13) Widerrufener Knoten: abgewiesen, laufende Aufgaben zurück in die Warteschlange
select set_config('test.uid', :admin, false);
select public.nx_ai_admin_worker_revoke((select (w->>'id')::uuid from jsonb_array_elements(public.nx_ai_admin_overview()->'workers') w where w->>'name' = 'JARON-DESKTOP2'));
set role anon;
select pg_temp.expect_error(format('select public.nx_ai_worker_claim(%L)', (select v from t where k='pc')), 'widerrufen');

-- 14) Agenten-Schlüssel: an eine App gebunden, nur Manifest-Befehle, Rechte, Ablauf
reset role;
insert into public.nx_apps(id, owner_id, name, capabilities) values
  ('00000000-0000-0000-0000-00000000aa01', '00000000-0000-0000-0000-0000000000b2', 'Creator Suite', '{"commands":[{"name":"settings.update"}]}'),
  ('00000000-0000-0000-0000-00000000aa02', '00000000-0000-0000-0000-0000000000a1', 'Fremde App', '{}');
insert into public.nx_app_logs(app_id, level, message) values ('00000000-0000-0000-0000-00000000aa01', 'info', 'gestartet');
set role authenticated;
select set_config('test.uid', :u2, false);
select pg_temp.expect_error('select public.nx_ai_agent_key_create(''00000000-0000-0000-0000-00000000aa02'', ''x'')', 'nicht erlaubt');
insert into t select 'ag', public.nx_ai_agent_key_create('00000000-0000-0000-0000-00000000aa01', 'Claude + Claude Code', '{read,command}', 30)->>'key';
insert into t select 'ag_ro', public.nx_ai_agent_key_create('00000000-0000-0000-0000-00000000aa01', 'nur lesen', '{read}', 7)->>'key';
set role anon;
do $$ declare a jsonb; begin
  a := public.nx_ai_agent_app((select v from t where k='ag'));
  if a->'app'->>'name' <> 'Creator Suite' or jsonb_array_length(a->'logs') <> 1 then raise exception 'agent_app: %', a; end if;
  perform public.nx_ai_agent_command((select v from t where k='ag'), 'settings.update', '{"x":1}');
  perform public.nx_ai_agent_command((select v from t where k='ag'), 'ping');
end $$;
select pg_temp.expect_error(format('select public.nx_ai_agent_command(%L, ''shell.exec'')', (select v from t where k='ag')), 'kennt den Befehl');
select pg_temp.expect_error(format('select public.nx_ai_agent_command(%L, ''ping'')', (select v from t where k='ag_ro')), 'fehlt das Recht');
set role authenticated;
select public.nx_ai_agent_key_revoke((select (e->>'id')::uuid from jsonb_array_elements(public.nx_ai_agent_keys_list()) e where e->>'label' = 'Claude + Claude Code'));
set role anon;
select pg_temp.expect_error(format('select public.nx_ai_agent_app(%L)', (select v from t where k='ag')), 'widerrufen');
reset role;
do $$ begin if (select count(*) from public.nx_app_commands where message like 'Agent:%') <> 2 then raise exception 'Befehle'; end if; end $$;

-- 14b) Agenten-Notizen (Claude ↔ Claude Code), nur mit gültigem Schlüssel, nur eigene App
set role authenticated;
select set_config('test.uid', :u2, false);
insert into t select 'ag2', public.nx_ai_agent_key_create('00000000-0000-0000-0000-00000000aa01', 'Notizen', '{read}', 7)->>'key';
set role anon;
do $$ declare n jsonb; begin
  perform public.nx_ai_agent_note((select v from t where k='ag2'), 'PR #12 ist bereit', 'claude-chat', 'claude-code', 'PR #12');
  perform public.nx_ai_agent_note((select v from t where k='ag2'), 'Engine läuft', 'claude-code');
  n := public.nx_ai_agent_notes((select v from t where k='ag2'));
  if jsonb_array_length(n) <> 2 or n->0->>'from' <> 'claude-chat' or n->0->>'to' <> 'claude-code' then raise exception 'notes: %', n; end if;
  if jsonb_array_length(public.nx_ai_agent_notes((select v from t where k='ag2'), null, 'niemand')) <> 1 then raise exception 'filter'; end if;
end $$;
select pg_temp.expect_error(format('select public.nx_ai_agent_note(%L, ''x'', ''Böse Quelle'')', (select v from t where k='ag2')), 'Absender');
select pg_temp.expect_error(format('select public.nx_ai_agent_note(%L, '''')', (select v from t where k='ag2')), 'leer');
select pg_temp.expect_error('select public.nx_ai_agent_notes(''nxg_kaputt'')', 'ungültig');
reset role;

-- 15) Pflege läuft
select public.nx_ai_maintain();
\echo 'nx_ai_net: alle Tests grün'
