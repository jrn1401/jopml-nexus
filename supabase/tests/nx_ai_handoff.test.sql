-- Tests für nx_ai_handoff.sql (gemeinsames Arbeitsprotokoll). Läuft nach den anderen Tests in derselben Datenbank.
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
create temp table h(k text primary key, v text);
grant all on h to anon, authenticated;
grant execute on all functions in schema pg_temp to anon, authenticated;

-- H1) Angemeldet: anlegen, nur eigene sehen, fortschreiben
set role authenticated;
select set_config('test.uid', :u2, false);
insert into h select 'h1', public.nx_ai_handoff_save('{"project":"Creator Suite","task":"Tracker einbauen","done":"CPU fertig","next":"GPU-Watt","files":["a.ts","b.ts"],"repo":"jrn1401/creator-suite","branch":"claude/x","reason":"Claude-Limit"}', null, 'claude-code')::text;
do $$ declare r record; begin
  select * into r from public.nx_ai_handoffs where id = (select v from h where k='h1')::uuid;
  if r.status <> 'offen' or r.from_agent <> 'claude-code' or cardinality(r.files) <> 2 or r.repo <> 'jrn1401/creator-suite' then raise exception 'H1 %', r; end if;
end $$;
select pg_temp.expect_error('select public.nx_ai_handoff_save(''{"project":"x","task":"y","repo":"../etc"}'')', 'check');
select pg_temp.expect_error('select public.nx_ai_handoff_save(''{"project":"x","task":"y"}'', null, ''Böse KI'')', 'Absender');
select pg_temp.expect_error('select public.nx_ai_handoff_save(''{"project":"x"}'')', 'null');
select set_config('test.uid', :u1, false);
do $$ begin if (select count(*) from public.nx_ai_handoffs) <> 0 then raise exception 'H1 fremde Übergabe sichtbar'; end if; end $$;
select pg_temp.expect_error(format('select public.nx_ai_handoff_save(''{"done":"x"}'', %L)', (select v from h where k='h1')), 'nicht gefunden');

-- H2) Agenten-Schlüssel: Liste offener Übergaben, übernehmen, erledigen
reset role;
set role authenticated;
select set_config('test.uid', :u2, false);
insert into h select 'ag', public.nx_ai_agent_key_create('00000000-0000-0000-0000-00000000aa01', 'Übergabe', '{read}', 7)->>'key';
set role anon;
do $$ declare l jsonb; k text := (select h.v from h where h.k='ag'); hid uuid := (select h.v from h where h.k='h1')::uuid; begin
  l := public.nx_ai_agent_handoffs(k);
  if jsonb_array_length(l) <> 1 or l->0->>'task' <> 'Tracker einbauen' or l->0 ? 'owner_id' then raise exception 'H2 Liste %', l; end if;
  perform public.nx_ai_agent_handoff_save(k, '{"status":"übernommen"}', hid, 'creator-suite');
  if jsonb_array_length(public.nx_ai_agent_handoffs(k)) <> 0 then raise exception 'H2 noch offen'; end if;
  l := public.nx_ai_agent_handoffs(k, 'übernommen');
  if l->0->>'taken_by' <> 'creator-suite' or l->0->>'done' <> 'CPU fertig' then raise exception 'H2 übernommen %', l; end if;
  perform public.nx_ai_agent_handoff_save(k, '{"status":"erledigt","done":"CPU + GPU fertig","next":""}', hid, 'creator-suite');
  if jsonb_array_length(public.nx_ai_agent_handoffs(k, null)) <> 1 then raise exception 'H2 alle'; end if;
  perform public.nx_ai_agent_handoff_save(k, '{"project":"Nexus","task":"Neue Aufgabe von Gemini"}', null, 'gemini');
end $$;
select pg_temp.expect_error(format('select public.nx_ai_agent_handoff_save(%L, ''{"status":"weg"}'', %L)', (select v from h where k='ag'), (select v from h where k='h1')), 'check');
select pg_temp.expect_error('select public.nx_ai_agent_handoffs(''nxg_kaputt'')', 'ungültig');
select pg_temp.expect_error('select public.nx_ai_handoff_save(''{"project":"x","task":"y"}'')', 'permission denied');
select pg_temp.expect_error('select public.nx_ai_handoff_cleanup()', 'permission denied');
select pg_temp.expect_error('select * from public.nx_ai_handoffs', 'permission denied');

-- H3) Grenze pro Minute, Aufräumen
reset role;
set role authenticated;
select set_config('test.uid', :u1, false);
do $$ begin for i in 1..20 loop perform public.nx_ai_handoff_save('{"project":"p","task":"t"}'); end loop; end $$;
select pg_temp.expect_error('select public.nx_ai_handoff_save(''{"project":"p","task":"t"}'')', 'Zu viele');
reset role;
update public.nx_ai_handoffs set updated_at = now() - interval '100 days' where status = 'erledigt';
update public.nx_ai_handoffs set updated_at = now() - interval '100 days' where owner_id = :u1 and task = 't' and id in (select id from public.nx_ai_handoffs where owner_id = :u1 limit 1);
do $$ declare n int := public.nx_ai_handoff_cleanup(); begin
  if n <> 1 then raise exception 'H3 cleanup %', n; end if;
  if (select count(*) from public.nx_ai_handoffs where owner_id = '00000000-0000-0000-0000-0000000000b1') <> 20 then raise exception 'H3 offene weg'; end if;
end $$;
do $$ begin if not exists (select 1 from cron.job where jobname = 'nx_ai_handoff_daily') then raise exception 'H3 cron'; end if; end $$;
\echo 'nx_ai_handoff: alle Tests bestanden'
