-- Tests für nx_extensions.sql (Erweiterungen + Automatisierungen). Lokal: bash supabase/tests/run-extensions.sh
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
grant execute on all functions in schema pg_temp to anon, authenticated;

-- 1) Nächster Lauf (Berlin-Zeit)
do $$ begin
  if public.nx_automation_next('{"type":"daily","at":"08:00"}', '2026-12-17 06:00:00+00') <> '2026-12-17 07:00:00+00' then raise exception 'daily vor 8 Uhr'; end if;
  if public.nx_automation_next('{"type":"daily","at":"08:00"}', '2026-12-17 08:00:00+00') <> '2026-12-18 07:00:00+00' then raise exception 'daily nach 8 Uhr'; end if;
  -- 17.12.2026 ist ein Donnerstag (4) → nächster Montag 21.12.
  if public.nx_automation_next('{"type":"weekly","weekday":1,"at":"09:30"}', '2026-12-17 12:00:00+00') <> '2026-12-21 08:30:00+00' then raise exception 'weekly'; end if;
  -- Sommerzeit: 1.7. 08:00 Berlin = 06:00 UTC
  if public.nx_automation_next('{"type":"daily","at":"08:00"}', '2027-07-01 00:00:00+00') <> '2027-07-01 06:00:00+00' then raise exception 'sommerzeit'; end if;
  if public.nx_automation_next('{"type":"interval","minutes":5}', '2026-12-17 00:00:00+00') <> '2026-12-17 00:15:00+00' then raise exception 'interval min 15'; end if;
  if public.nx_automation_next('{"type":"manual"}') is not null then raise exception 'manual'; end if;
end $$;

-- 2) Prüfung der Eingaben
do $$ begin
  if public.nx_automation_problem('{"type":"shell"}', '[]') is null then raise exception 'shell erlaubt'; end if;
  if public.nx_automation_problem('{"type":"interval","minutes":5}', '[{"type":"notify","title":"x"}]') not like '%15 Minuten%' then raise exception 'takt'; end if;
  if public.nx_automation_problem('{"type":"daily","at":"25:00"}', '[{"type":"notify","title":"x"}]') is null then raise exception 'uhrzeit'; end if;
  if public.nx_automation_problem('{"type":"daily"}', '[{"type":"webhook","title":"x","url":"http://evil"}]') not like '%Nur Benachrichtigung%' then raise exception 'webhook erlaubt'; end if;
  if public.nx_automation_problem('{"type":"daily"}', '[{"type":"task","title":""}]') is null then raise exception 'leerer titel'; end if;
  if public.nx_automation_problem('{"type":"weekly","weekday":3,"at":"07:15"}', '[{"type":"task","title":"Müll","due_in_days":1},{"type":"notify","title":"Müll raus"}]') is not null then raise exception 'gültig abgelehnt'; end if;
end $$;

-- 3) Nutzer legt an, sieht nur eigene Zeilen, Grenzen greifen
set role authenticated;
select set_config('test.uid', :u1, false);
insert into public.nx_automations(name, trigger, actions) values ('Morgens', '{"type":"daily","at":"08:00"}', '[{"type":"notify","title":"Guten Morgen"},{"type":"task","title":"Plan machen","due_in_days":0}]');
insert into public.nx_automations(name, trigger, actions) values ('Manuell', '{"type":"manual"}', '[{"type":"task","title":"Hand"}]');
select pg_temp.expect_error($q$insert into public.nx_automations(name, trigger, actions) values ('x', '{"type":"interval","minutes":1}', '[{"type":"notify","title":"x"}]')$q$, 'automation_invalid');
select pg_temp.expect_error($q$insert into public.nx_automations(owner_id, name, trigger, actions) values ('00000000-0000-0000-0000-0000000000b2', 'fremd', '{"type":"manual"}', '[{"type":"notify","title":"x"}]')$q$, 'row-level security');
do $$ begin if (select next_run from public.nx_automations where name = 'Morgens') is null then raise exception 'next_run fehlt'; end if; end $$;
-- next_run kann nicht vorgezogen werden
update public.nx_automations set next_run = now() - interval '1 day' where name = 'Morgens';
do $$ begin if (select next_run from public.nx_automations where name = 'Morgens') < now() then raise exception 'next_run vorgezogen'; end if; end $$;
insert into public.nx_my_extensions(kind, item_id, permissions) values ('plugin', 'gaming', '{kinetz.worker.own}');
select pg_temp.expect_error($q$insert into public.nx_my_extensions(kind, item_id) values ('plugin', '../evil')$q$, 'check constraint');
select pg_temp.expect_error('select public.nx_automation_tick()', 'permission denied');
select pg_temp.expect_error('select * from public._nx_automation_exec(gen_random_uuid())', 'permission denied');
-- Jetzt ausführen: legt Aufgabe für u1 an, zweites Mal innerhalb 1 Minute gesperrt
select public.nx_automation_run_now((select id from public.nx_automations where name = 'Manuell'));
select pg_temp.expect_error($q$select public.nx_automation_run_now((select id from public.nx_automations where name = 'Manuell'))$q$, 'rate_limited');
do $$ begin if (select count(*) from public.nx_automation_runs) <> 1 then raise exception 'run fehlt'; end if; end $$;

-- 4) Anderer Nutzer sieht nichts und darf nichts ausführen
select set_config('test.uid', :u2, false);
do $$ begin
  if (select count(*) from public.nx_automations) + (select count(*) from public.nx_my_extensions) + (select count(*) from public.nx_automation_runs) <> 0 then raise exception 'fremde Zeilen sichtbar'; end if;
end $$;
select pg_temp.expect_error($q$select public.nx_automation_run_now('00000000-0000-0000-0000-000000000000')$q$, 'not_found');
update public.nx_automations set name = 'gekapert';
reset role;
do $$ begin if exists (select 1 from public.nx_automations where name = 'gekapert') then raise exception 'fremdes update'; end if; end $$;
set role anon;
select pg_temp.expect_error('select * from public.nx_automations', 'permission denied');
select pg_temp.expect_error($q$select public.nx_automation_run_now('00000000-0000-0000-0000-000000000000')$q$, 'permission denied');
reset role;

-- 5) Cron führt fällige aus, nur für den Besitzer, und plant neu
select set_config('nx.automation_internal', 'on', false);   -- Uhr vorstellen (wie der Cron es sähe)
update public.nx_automations set next_run = now() - interval '1 minute' where name = 'Morgens';
select set_config('nx.automation_internal', 'off', false);
do $$ declare n int; begin
  n := public.nx_automation_tick();
  if n <> 1 then raise exception 'tick %', n; end if;
  if (select count(*) from public.nx_notifications where owner_id = '00000000-0000-0000-0000-0000000000b1' and title = 'Guten Morgen') <> 1 then raise exception 'notify'; end if;
  if (select count(*) from public.nx_tasks where owner_id = '00000000-0000-0000-0000-0000000000b1') <> 2 then raise exception 'tasks'; end if;
  if (select next_run from public.nx_automations where name = 'Morgens') <= now() then raise exception 'nicht neu geplant'; end if;
  if (select last_status from public.nx_automations where name = 'Morgens') not like '2 Aktion%' then raise exception 'status'; end if;
  if (select count(*) from public.nx_tasks where owner_id <> '00000000-0000-0000-0000-0000000000b1') <> 0 then raise exception 'fremde Aufgaben'; end if;
  if not exists (select 1 from cron.job where jobname = 'nx_automation_5m') then raise exception 'cron fehlt'; end if;
end $$;

-- 6) Fehler in einer Aktion wird protokolliert, nicht verschluckt
alter table public.nx_tasks add constraint t_no_boom check (title <> 'boom');
set role authenticated;
select set_config('test.uid', :u1, false);
insert into public.nx_automations(name, trigger, actions) values ('Kaputt', '{"type":"manual"}', '[{"type":"task","title":"boom"}]');
select public.nx_automation_run_now((select id from public.nx_automations where name = 'Kaputt'));
reset role;
do $$ begin
  if (select status from public.nx_automation_runs r join public.nx_automations a on a.id = r.automation_id where a.name = 'Kaputt') <> 'fehler' then raise exception 'fehler nicht protokolliert'; end if;
end $$;

-- 7) Grenze 20 pro Konto
set role authenticated;
select set_config('test.uid', :u2, false);
do $$ begin for i in 1..20 loop insert into public.nx_automations(name, trigger, actions) values ('n' || i, '{"type":"manual"}', '[{"type":"notify","title":"x"}]'); end loop; end $$;
select pg_temp.expect_error($q$insert into public.nx_automations(name, trigger, actions) values ('zu viel', '{"type":"manual"}', '[{"type":"notify","title":"x"}]')$q$, 'automation_limit');
reset role;
\echo 'nx_extensions: alle Tests bestanden'
