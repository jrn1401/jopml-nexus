-- Tests für nx_plans.sql (Tarife, Limits, Flutschutz). Lokal: bash supabase/tests/run.sh
\set ON_ERROR_STOP 1
\set admin '''00000000-0000-0000-0000-0000000000a1'''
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

-- 1) Standard-Tarif + eigener Tarif sichtbar; Tabellen nicht direkt lesbar
set role authenticated;
select set_config('test.uid', :u1, false);
do $$ declare p jsonb := public.nx_my_plan(); begin
  if p->'plan'->>'key' <> 'basis' or (p->'limits'->>'tasks')::int <> 500 or jsonb_array_length(p->'plans') <> 3 then raise exception 'my_plan %', p; end if;
end $$;
select pg_temp.expect_error('select * from public.nx_plans', 'permission denied');
select pg_temp.expect_error('select * from public.nx_user_plans', 'permission denied');
select pg_temp.expect_error('select public.nx_admin_plans()', 'Nur für Admins');
select pg_temp.expect_error('select public.nx_admin_plan_assign(''user@x'', ''pro'')', 'Nur für Admins');
reset role;
set role anon;
select pg_temp.expect_error('select public.nx_my_plan()', 'permission denied');
reset role;

-- 2) Admin: kleiner Test-Tarif, Nutzer zuordnen → Limit greift
set role authenticated;
select set_config('test.uid', :admin, false);
select public.nx_admin_plan_save('{"key":"mini","name":"Mini","limits":{"tasks":2,"writes_per_min":5,"ai_requests":3}}');
select pg_temp.expect_error('select public.nx_admin_plan_save(''{"key":"x1","name":"X","limits":{"hack":1}}'')', 'Unbekannte Grenze');
select pg_temp.expect_error('select public.nx_admin_plan_save(''{"key":"x1","name":"X","limits":{"tasks":-5}}'')', 'ganze Zahl');
select public.nx_admin_plan_assign('user@x', 'mini', null, 'Test');
do $$ begin if jsonb_array_length(public.nx_admin_plans()->'assignments') <> 1 then raise exception 'assignments'; end if; end $$;
select pg_temp.expect_error('select public.nx_admin_plan_delete(''mini'')', 'noch Nutzern');
select pg_temp.expect_error('select public.nx_admin_plan_delete(''basis'')', 'Standard');
select set_config('test.uid', :u1, false);
insert into public.nx_tasks(title) values ('a'), ('b');
select pg_temp.expect_error('insert into public.nx_tasks(title) values (''c'')', 'höchstens 2 Aufgaben');
-- anderer Nutzer: Basis-Tarif, kein Problem
select set_config('test.uid', :u2, false);
insert into public.nx_tasks(title) values ('a'), ('b'), ('c');
reset role;
do $$ begin if (select count(*) from public.nx_tasks where owner_id = '00000000-0000-0000-0000-0000000000b2') <> 3 then raise exception 'owner_id gesetzt?'; end if;
  if (select (public.jopml_ai_policy('00000000-0000-0000-0000-0000000000b1')).daily_requests) <> 3 then raise exception 'ai tarif'; end if;
  if (select (public.jopml_ai_policy('00000000-0000-0000-0000-0000000000b2')).daily_requests) <> 30 then raise exception 'ai standard'; end if;
end $$;
-- eigene Nutzer-Grenze schlägt Tarif
insert into public.jopml_ai_limits(user_id, daily_limit) values ('00000000-0000-0000-0000-0000000000b1', 9);
do $$ begin if (select (public.jopml_ai_policy('00000000-0000-0000-0000-0000000000b1')).daily_requests) <> 9 then raise exception 'override'; end if; end $$;
select public.jopml_ai_hit('00000000-0000-0000-0000-0000000000b2');

-- 3) Flutschutz: Mini erlaubt 5 neue Einträge pro Minute (2 Aufgaben schon verbraucht + 1 abgelehnt zählt mit)
set role authenticated;
select set_config('test.uid', :u1, false);
insert into public.nx_events(name) values ('E1');
select pg_temp.expect_error('insert into public.nx_events(name) values (''E2''), (''E3''), (''E4'')', 'Zu viele neue Einträge');
reset role;
update public.nx_write_rate set win = win - interval '2 minutes';
set role authenticated;
insert into public.nx_events(name) values ('E2');
reset role;

-- 4) Befristung abgelaufen → wieder Basis
update public.nx_user_plans set until = now() - interval '1 day';
set role authenticated;
select set_config('test.uid', :u1, false);
insert into public.nx_tasks(title) values ('c');
do $$ begin if public.nx_my_plan()->'plan'->>'key' <> 'basis' then raise exception 'abgelaufen'; end if; end $$;
-- Zurück auf Standard
select set_config('test.uid', :admin, false);
select public.nx_admin_plan_assign('00000000-0000-0000-0000-0000000000b1', null);
select public.nx_admin_plan_delete('mini');
reset role;

-- 5) Websites: Limit aus Tarif, HTML weiterhin entschärft
set role authenticated;
select set_config('test.uid', :u2, false);
insert into public.nx_sites(slug, title, html) values ('s', 'S', '<script>x</script><b onclick="x()">hi</b>');
reset role;
do $$ begin if (select html from public.nx_sites where slug = 's') like '%<script%' or (select html from public.nx_sites where slug = 's') like '%onclick%' then raise exception 'html'; end if; end $$;
\echo 'nx_plans: alle Tests grün'
