-- Tests für nx_for_all.sql: jeder Nutzer sieht und ändert nur seine eigenen Schulthemen, Dateien und Kurzlinks.
\set ON_ERROR_STOP 1
\set u1 '''00000000-0000-0000-0000-0000000000b1'''
\set u2 '''00000000-0000-0000-0000-0000000000b2'''
\set anonu '''00000000-0000-0000-0000-0000000000c1'''
create or replace function pg_temp.expect_error(sql text, needle text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then
    if position(needle in sqlerrm) = 0 then raise exception 'Falscher Fehler für %: % (erwartet: %)', sql, sqlerrm, needle; end if;
    return;
  end;
  raise exception 'Kein Fehler für: % (erwartet: %)', sql, needle;
end $$;
grant execute on all functions in schema pg_temp to anon, authenticated;
delete from public.nx_write_rate;

-- 1) Nutzer 1 legt an: Schulthema, Projekt, Datei, Kurzlink
set role authenticated;
select set_config('test.uid', :u1, false);
insert into public.nx_school_links(fach, thema, url, owner_id) values ('Mathe', 'Analysis', 'https://claude.ai/public/artifacts/x', '00000000-0000-0000-0000-0000000000b2');
select pg_temp.expect_error($$insert into public.nx_school_links(fach, thema, url) values ('Mathe', 'X', 'https://evil.example/x')$$, 'check');
insert into public.nx_projects(id, name) values ('11111111-1111-1111-1111-111111111111', 'P1');
insert into public.nx_files(file_name, file_size, storage_path, project_id) values ('a.pdf', 1000, 'u/00000000-0000-0000-0000-0000000000b1/22222222-2222-2222-2222-222222222222-a.pdf', '11111111-1111-1111-1111-111111111111');
select pg_temp.expect_error($$insert into public.nx_files(file_name, file_size, storage_path) values ('b', 1, 'u/00000000-0000-0000-0000-0000000000b2/22222222-2222-2222-2222-222222222223-b')$$, 'Speicherpfad');
select pg_temp.expect_error($$insert into public.nx_files(file_name, file_size, storage_path) values ('b', 1, 'blobs/abc')$$, 'Speicherpfad');
insert into public.nx_links(slug, target, label, channel) values ('Mein-Link', 'https://example.org/', 'Bio', 'instagram');
select pg_temp.expect_error($$insert into public.nx_links(slug, target) values ('admin-link', 'https://example.org/')$$, 'gibt es schon');
select pg_temp.expect_error($$insert into public.nx_links(slug, target) values ('xss-link', 'javascript:alert(1)')$$, 'check');
reset role;
do $$ begin
  if (select owner_id from public.nx_school_links) <> '00000000-0000-0000-0000-0000000000b1' then raise exception 'owner_id nicht erzwungen'; end if;
  if (select slug from public.nx_links) <> 'mein-link' then raise exception 'slug klein'; end if;
end $$;

-- 2) Nutzer 2 sieht nichts von Nutzer 1 und kann nichts ändern/löschen
set role authenticated;
select set_config('test.uid', :u2, false);
do $$ begin
  if (select count(*) from public.nx_school_links) + (select count(*) from public.nx_files) + (select count(*) from public.nx_links) + (select count(*) from public.nx_link_hits) <> 0 then raise exception 'fremde Daten sichtbar'; end if;
  if jsonb_array_length(public.nx_links_stats(30)->'links') <> 0 then raise exception 'fremde Links in Statistik'; end if;
end $$;
update public.nx_school_links set thema = 'gehackt';
delete from public.nx_files;
delete from public.nx_links;
select pg_temp.expect_error($$insert into public.nx_files(file_name, file_size, storage_path, project_id) values ('c', 1, 'u/00000000-0000-0000-0000-0000000000b2/22222222-2222-2222-2222-222222222224-c', '11111111-1111-1111-1111-111111111111')$$, 'Projekt gehört nicht dir');
select pg_temp.expect_error($$insert into public.nx_links(slug, target) values ('mein-link', 'https://example.org/')$$, 'duplicate');
reset role;
do $$ begin
  if (select thema from public.nx_school_links) <> 'Analysis' then raise exception 'fremdes Update ging durch'; end if;
  if (select count(*) from public.nx_files) <> 1 or (select count(*) from public.nx_links) <> 1 then raise exception 'fremdes Löschen ging durch'; end if;
end $$;

-- 3) Besitzer darf nicht an Zählern / Pfad drehen; Klicks kommen nur über cc_link_hit (Dienst)
set role authenticated;
select set_config('test.uid', :u1, false);
select pg_temp.expect_error($$update public.nx_links set clicks = 999$$, 'permission denied');
select pg_temp.expect_error($$update public.nx_files set storage_path = 'u/x'$$, 'permission denied');
update public.nx_files set note = 'ok', category = 'doku';
select pg_temp.expect_error($$select public.cc_link_hit('mein-link', 'mobile', '')$$, 'forbidden');
reset role;
select set_config('test.uid', '', false);
select set_config('request.jwt.claims', '{"role":"service_role"}', false);
do $$ begin
  if public.cc_link_hit('mein-link', 'mobile', 'insta') <> 'https://example.org/' then raise exception 'Weiterleitung Nutzerlink'; end if;
  if public.cc_link_hit('admin-link', 'pc', '') <> 'https://example.org/admin' then raise exception 'Weiterleitung Adminlink'; end if;
  if public.cc_link_hit('gibtsnicht', 'pc', '') is not null then raise exception 'unbekannter Link'; end if;
end $$;
select set_config('request.jwt.claims', '', false);
set role authenticated;
select set_config('test.uid', :u1, false);
do $$ declare s jsonb := public.nx_links_stats(30); begin
  if (s->'links'->0->>'clicks')::int <> 1 or (s->'links'->0->>'recent')::int <> 1 or s->'links'->0 ? 'owner_id' then raise exception 'stats %', s; end if;
  if (select count(*) from public.nx_link_hits) <> 1 then raise exception 'eigene Hits sichtbar'; end if;
end $$;

-- 4) Tarif-Grenze für Speicher (Tarif „mini“ aus nx_plans.test.sql hat keine storage_mb → Standard 500 MB)
select pg_temp.expect_error($$insert into public.nx_files(file_name, file_size, storage_path) values ('gross', 52428801, 'u/00000000-0000-0000-0000-0000000000b1/22222222-2222-2222-2222-222222222225-g')$$, 'check');
-- Gäste (anonym) dürfen keine Dateien/Kurzlinks
select set_config('test.uid', :anonu, false);
select set_config('request.jwt.claims', '{"is_anonymous":true}', false);
select pg_temp.expect_error($$insert into public.nx_links(slug, target) values ('gast-link', 'https://example.org/')$$, 'Google-Konto');
select set_config('request.jwt.claims', '', false);
reset role;
set role anon;
select pg_temp.expect_error('select * from public.nx_links', 'permission denied');
select pg_temp.expect_error('select public.nx_links_stats(30)', 'permission denied');
reset role;

-- 5) Eigener KI-Verbrauch nur für sich selbst
insert into public.nx_ai_usage(owner_id, day, requests, tokens) values ('00000000-0000-0000-0000-0000000000b1', current_date, 5, 100), ('00000000-0000-0000-0000-0000000000b2', current_date, 9, 900);
set role authenticated;
select set_config('test.uid', :u1, false);
do $$ declare u jsonb := public.nx_my_ai_usage(7); begin
  if jsonb_array_length(u->'days') <> 7 or (u->'days'->6->>'requests')::int <> 5 then raise exception 'usage %', u; end if;
end $$;
-- 6) Konto-Daten löschen räumt die neuen Bereiche mit ab
select public.nx_delete_my_data();
reset role;
do $$ begin
  if exists (select 1 from public.nx_links where owner_id = '00000000-0000-0000-0000-0000000000b1') or exists (select 1 from public.nx_files where owner_id = '00000000-0000-0000-0000-0000000000b1')
     or exists (select 1 from public.nx_school_links where owner_id = '00000000-0000-0000-0000-0000000000b1') then raise exception 'delete_my_data'; end if;
end $$;
\echo 'nx_for_all: alle Tests bestanden'
