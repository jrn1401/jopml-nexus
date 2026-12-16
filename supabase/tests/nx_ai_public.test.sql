-- Tests für nx_ai_public.sql (KI-Netz für alle). Läuft nach nx_ai_net.test.sql in derselben Datenbank.
\set ON_ERROR_STOP 1
\set admin '''00000000-0000-0000-0000-0000000000a1'''
\set u1 '''00000000-0000-0000-0000-0000000000b1'''
\set u3 '''00000000-0000-0000-0000-0000000000b3'''
\set u4 '''00000000-0000-0000-0000-0000000000b4'''
\set anon_u '''00000000-0000-0000-0000-0000000000c1'''

create or replace function pg_temp.expect_error(sql text, needle text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then
    if position(needle in sqlerrm) = 0 then raise exception 'Falscher Fehler für %: % (erwartet: %)', sql, sqlerrm, needle; end if;
    return;
  end;
  raise exception 'Kein Fehler für: % (erwartet: %)', sql, needle;
end $$;
create temp table p(k text primary key, v text);
grant all on p to anon, authenticated;
grant execute on all functions in schema pg_temp to anon, authenticated;
insert into auth.users(id,email) values (:u3,'u3@x'),(:u4,'u4@x');
delete from public.nx_ai_redeem_attempts;

-- P1) Mitglieder per Schlüssel sind „freund“; ohne Mitgliedschaft kein Creator-Zugang; gesperrt auch nicht
set role authenticated;
select set_config('test.uid', :u1, false);
do $$ begin if (public.nx_ai_me()->>'tier') <> 'freund' then raise exception 'P1 tier %', public.nx_ai_me()->>'tier'; end if; end $$;
select set_config('test.uid', :u4, false);
do $$ begin if (public.nx_ai_me()->>'creator') <> 'false' then raise exception 'P1 ohne Mitgliedschaft'; end if; end $$;
reset role; update public.nx_ai_members set blocked_at = null; set role authenticated;

-- P2) Selbst beitreten: basis mit Creator-Zugang, kleines Limit; anonym nicht
select set_config('test.uid', :anon_u, false);
select pg_temp.expect_error('select public.nx_ai_join()', 'Bitte mit Google anmelden');
select set_config('test.uid', :u3, false);
do $$ declare m jsonb := public.nx_ai_join(); begin
  if m->>'member' <> 'true' or m->>'tier' <> 'basis' or m->>'creator' <> 'true' or (m->>'daily_limit')::int <> 20 then raise exception 'P2 %', m; end if;
  m := public.nx_ai_join(); if m->>'tier' <> 'basis' then raise exception 'P2 zweimal'; end if;
end $$;

-- P3) Eigener PC: Token, nicht vertrauenswürdig, max. 5, nur eigene widerrufen
insert into p select 'w3', public.nx_ai_my_worker_create('Lisas PC')->>'token';
do $$ begin if (select v from p where k='w3') !~ '^nxw_[0-9a-f]{48}$' then raise exception 'P3 Format'; end if; end $$;
select public.nx_ai_my_worker_create('PC ' || g) from generate_series(2,5) g;
select pg_temp.expect_error('select public.nx_ai_my_worker_create(''zu viel'')', 'Höchstens 5 eigene PCs');
reset role;
do $$ begin if exists (select 1 from public.nx_ai_workers where created_by = '00000000-0000-0000-0000-0000000000b3' and (trusted or 'archive' = any(kinds))) then raise exception 'P3 trusted/archive'; end if; end $$;
insert into p select 'pc5', id::text from public.nx_ai_workers where name = 'PC 5';
set role authenticated;
select set_config('test.uid', :u4, false);
select pg_temp.expect_error(format('select public.nx_ai_my_worker_revoke(%L)', (select v from p where k='pc5')), 'PC nicht gefunden');
select set_config('test.uid', :u3, false);
select public.nx_ai_my_worker_revoke((select v from p where k='pc5')::uuid);

-- P4) Fremde Aufgaben gehen NICHT an Community-PCs; eigene schon; mit Erlaubnis auch fremde
select set_config('test.uid', :anon_u, false);
select public.nx_ai_worker_hello((select v from p where k='w3'), '{tiny:1b}', '{}');
select set_config('test.uid', :u1, false);
reset role; update public.nx_ai_jobs set status = 'cancelled' where status in ('queued','running'); set role authenticated;
insert into p select 'j_u1', public.nx_ai_submit('chat', 'tiny:1b', '{"messages":[]}');
do $$ begin if public.nx_ai_worker_claim((select v from p where k='w3')) is not null then raise exception 'P4 fremde Aufgabe an Community-PC'; end if; end $$;
select set_config('test.uid', :u3, false);
insert into p select 'j_u3', public.nx_ai_submit('chat', 'tiny:1b', '{"messages":[]}');
do $$ begin if (public.nx_ai_worker_claim((select v from p where k='w3'))->>'id') <> (select v from p where k='j_u3') then raise exception 'P4 eigene Aufgabe'; end if; end $$;
select set_config('test.uid', :u1, false);
select public.nx_ai_set_community(true);
do $$ begin if (public.nx_ai_worker_claim((select v from p where k='w3'))->>'id') <> (select v from p where k='j_u1') then raise exception 'P4 mit Erlaubnis'; end if; end $$;
select public.nx_ai_set_community(false);

-- P5) Bonus fürs Teilen: aktiver eigener PC gibt +100
select set_config('test.uid', :u3, false);
do $$ begin if (public.nx_ai_me()->>'daily_limit')::int <> 120 then raise exception 'P5 Bonus %', public.nx_ai_me()->>'daily_limit'; end if; end $$;

-- P6) Schlüssel einlösen stuft basis → freund hoch
select set_config('test.uid', :admin, false);
insert into p select 'inv', public.nx_ai_admin_invite_create('Für Lisa (Upgrade)', 14)->>'code';
select set_config('test.uid', :u3, false);
do $$ declare r jsonb := public.nx_ai_redeem((select v from p where k='inv')); begin
  if r->>'ok' <> 'true' or r->>'upgraded' <> 'true' then raise exception 'P6 %', r; end if;
  if public.nx_ai_me()->>'tier' <> 'freund' or (public.nx_ai_me()->>'daily_limit')::int <> 300 then raise exception 'P6 %', public.nx_ai_me(); end if;
end $$;

-- P7) Übersicht: nur eigene Daten; Admin sieht Stufe/Besitzer
do $$ declare o jsonb := public.nx_ai_my_overview(); begin
  if jsonb_array_length(o->'workers') <> 4 then raise exception 'P7 workers %', jsonb_array_length(o->'workers'); end if;
  if exists (select 1 from jsonb_array_elements(o->'jobs') j where j->>'id' = (select v from p where k='j_u1')) then raise exception 'P7 fremde Jobs'; end if;
end $$;
select pg_temp.expect_error('select public.nx_ai_admin_member_tier(''00000000-0000-0000-0000-0000000000b3'', ''basis'')', 'Nur für Admins');
select set_config('test.uid', :admin, false);
do $$ declare o jsonb := public.nx_ai_admin_overview(); begin
  if not exists (select 1 from jsonb_array_elements(o->'members') m where m->>'email' = 'u3@x' and m->>'tier' = 'freund') then raise exception 'P7 admin tier'; end if;
  if not exists (select 1 from jsonb_array_elements(o->'workers') w where w->>'owner' = 'u3@x' and w->>'trusted' = 'false') then raise exception 'P7 admin owner'; end if;
end $$;
select public.nx_ai_admin_member_tier('00000000-0000-0000-0000-0000000000b3', 'basis');

-- P8) Rechte: anon darf nichts davon, Limit-Hilfsfunktion ist intern
reset role; set role anon;
select pg_temp.expect_error('select public.nx_ai_join()', 'permission denied');
select pg_temp.expect_error('select public.nx_ai_my_overview()', 'permission denied');
reset role; set role authenticated;
select pg_temp.expect_error('select public.nx_ai_effective_limit(auth.uid())', 'permission denied');
reset role;
\echo 'nx_ai_public: alle Tests bestanden'
