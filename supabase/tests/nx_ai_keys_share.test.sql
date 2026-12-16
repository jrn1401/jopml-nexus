-- Tests für nx_ai_keys_share.sql (KI-Schlüssel Nexus ↔ Creator Suite)
\set ON_ERROR_STOP 1
\set u1 '''00000000-0000-0000-0000-0000000000b1'''
\set u2 '''00000000-0000-0000-0000-0000000000b2'''
create or replace function pg_temp.expect_error(sql text, needle text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then
    if position(needle in sqlerrm) = 0 then raise exception 'Falscher Fehler für %: % (erwartet: %)', sql, sqlerrm, needle; end if;
    return;
  end;
  raise exception 'Kein Fehler für: % (erwartet: %)', sql, needle;
end $$;
create temp table kv(k text primary key, v text);
grant all on kv to anon, authenticated;
grant execute on all functions in schema pg_temp to anon, authenticated;

-- Testdaten: u1 hat Gemini (2×), Groq (fehlerhaft) und Netlify (kein KI-Anbieter); u2 hat OpenAI
select public.cc_conn_store(:u1, 'gemini', 'Gemini alt', '', 'AIza-alt-aaaa1111', '{}');
select public.cc_conn_store(:u1, 'gemini', 'Gemini neu', '', 'AIza-neu-bbbb2222', '{}');
select public.cc_conn_store(:u1, 'groq', 'Groq', '', 'gsk_kaputt_cccc3333', '{}');
update public.cc_connections set status = 'error' where provider = 'groq';
select public.cc_conn_store(:u1, 'netlify', 'Netlify', '', 'nfp_geheim_dddd4444', '{}');
select public.cc_conn_store(:u2, 'openai', 'OpenAI', '', 'sk-fremd-eeee5555', '{}');

-- K1) Anlegen nur angemeldet mit Google; Klartext nur einmal, gespeichert nur der Hash
set role anon;
select pg_temp.expect_error('select public.nx_ai_keylink_create()', 'permission denied');
reset role;
set role authenticated;
select set_config('test.uid', :u1, false);
insert into kv select 'l1', public.nx_ai_keylink_create('Suite PC')->>'key';
do $$ declare k text := (select v from kv where k='l1'); begin
  if k !~ '^nxs_[0-9a-f]{48}$' then raise exception 'K1 Format %', k; end if;
  if (public.nx_ai_keylink_status()->>'active')::boolean is not true then raise exception 'K1 Status'; end if;
end $$;
select pg_temp.expect_error('select count(*) from public.nx_ai_key_links', 'permission denied');
reset role;
do $$ begin
  if exists (select 1 from public.nx_ai_key_links where key_hash = (select v from kv where k='l1')) then raise exception 'K1 Klartext gespeichert'; end if;
end $$;

-- K2) Pull (ohne Anmeldung, nur mit Verbindungsschlüssel): nur eigene KI-Schlüssel, neueste zuerst, ohne fehlerhafte
set role anon;
select set_config('test.uid', '', false);
do $$ declare j jsonb := public.nx_ai_keylink_pull((select v from kv where k='l1')); begin
  if jsonb_array_length(j) <> 2 then raise exception 'K2 Anzahl %', j; end if;
  if j->0->>'key' <> 'AIza-neu-bbbb2222' or j->1->>'key' <> 'AIza-alt-aaaa1111' then raise exception 'K2 Reihenfolge %', j; end if;
  if j::text like '%nfp_%' or j::text like '%sk-fremd%' or j::text like '%gsk_%' then raise exception 'K2 zu viel %', j; end if;
end $$;
select pg_temp.expect_error('select public.nx_ai_keylink_pull(''nxs_kaputt'')', 'ungültig');
select pg_temp.expect_error('select public.nx_ai_keylink_pull(''nxs_' || repeat('0', 48) || ''')', 'ungültig');
select pg_temp.expect_error('select public._nx_ai_keylink_owner(''x'', ''pull'')', 'permission denied');

-- K3) Push: neu, doppelt (gleiche Endung) wird erkannt, Fremdanbieter und Leerzeichen abgelehnt
do $$ declare l text := (select v from kv where k='l1'); a jsonb; b jsonb; begin
  a := public.nx_ai_keylink_push(l, 'groq', 'gsk_neu_ffff6666', 'Groq aus Suite');
  b := public.nx_ai_keylink_push(l, 'groq', 'gsk_neu_ffff6666');
  if (a->>'created')::boolean is not true or (b->>'created')::boolean is not false or a->>'id' <> b->>'id' then raise exception 'K3 % %', a, b; end if;
end $$;
select pg_temp.expect_error('select public.nx_ai_keylink_push((select v from kv where k=''l1''), ''netlify'', ''nfp_xxxxxxxxxx'')', 'nicht geteilt');
select pg_temp.expect_error('select public.nx_ai_keylink_push((select v from kv where k=''l1''), ''groq'', ''gsk mit leer'')', 'ungültig');
reset role;
do $$ begin
  if (select owner_id from public.cc_connections where hint = '…6666') <> '00000000-0000-0000-0000-0000000000b1' then raise exception 'K3 Besitzer'; end if;
  if (select account from public.cc_connections where hint = '…6666') <> 'Creator Suite' then raise exception 'K3 Herkunft'; end if;
end $$;

-- K4) Rotation: neuer Schlüssel macht den alten ungültig; Widerruf
set role authenticated;
select set_config('test.uid', :u1, false);
insert into kv select 'l2', public.nx_ai_keylink_create()->>'key';
set role anon;
select pg_temp.expect_error('select public.nx_ai_keylink_pull((select v from kv where k=''l1''))', 'ersetzt');
do $$ begin if jsonb_array_length(public.nx_ai_keylink_pull((select v from kv where k='l2'))) <> 3 then raise exception 'K4 neuer Schlüssel'; end if; end $$;
set role authenticated;
select public.nx_ai_keylink_revoke();
do $$ begin if (public.nx_ai_keylink_status()->>'active')::boolean then raise exception 'K4 Widerruf'; end if; end $$;
-- andere Person sieht nichts von u1
select set_config('test.uid', :u2, false);
do $$ begin if (public.nx_ai_keylink_status()->>'active')::boolean then raise exception 'K4 fremd'; end if; end $$;
set role anon;
select pg_temp.expect_error('select public.nx_ai_keylink_pull((select v from kv where k=''l2''))', 'ersetzt');

-- K5) Bremse: 60 Abrufe pro Stunde
reset role;
set role authenticated;
select set_config('test.uid', :u2, false);
insert into kv select 'l3', public.nx_ai_keylink_create()->>'key';
set role anon;
do $$ declare l text := (select v from kv where k='l3'); begin
  for i in 1..60 loop perform public.nx_ai_keylink_pull(l); end loop;
end $$;
select pg_temp.expect_error('select public.nx_ai_keylink_pull((select v from kv where k=''l3''))', 'Zu viele');
reset role;
select 'nx_ai_keys_share: alle Tests bestanden' as ok;
