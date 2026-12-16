-- nx_my_logins: nur eigene Anmeldungen, neues Gerät erkannt, anon darf nicht
\set ON_ERROR_STOP 1
create table if not exists public.cc_login_log (id bigserial primary key, user_id uuid, email text, admin boolean, ip text, ua text, device text, ts timestamptz default now());
alter table public.cc_login_log enable row level security;
\i migrations/nx_my_security.sql
insert into public.cc_login_log(user_id, ua, device, ip, ts) values
  ('00000000-0000-0000-0000-0000000000b1', 'UA-1', 'Chrome auf Windows', '1.1.1.1', now() - interval '2 days'),
  ('00000000-0000-0000-0000-0000000000b1', 'UA-1', 'Chrome auf Windows', '1.1.1.1', now() - interval '1 day'),
  ('00000000-0000-0000-0000-0000000000b1', 'UA-2', 'Safari auf iPhone/iPad', '2.2.2.2', now()),
  ('00000000-0000-0000-0000-0000000000b2', 'UA-9', 'Fremd', '9.9.9.9', now());
set test.uid = '00000000-0000-0000-0000-0000000000b1';
set role authenticated;
do $$ declare r jsonb := public.nx_my_logins(); begin
  if jsonb_array_length(r) <> 3 then raise exception 'erwartet 3 eigene, bekam %', r; end if;
  if r->0->>'device' <> 'Safari auf iPhone/iPad' or not (r->0->>'new_device')::boolean then raise exception 'neuestes = neues Gerät: %', r->0; end if;
  if (r->1->>'new_device')::boolean then raise exception 'bekanntes Gerät falsch markiert'; end if;
  if r::text like '%Fremd%' then raise exception 'fremde Zeile sichtbar'; end if;
end $$;
reset role;
set role anon;
do $$ begin perform public.nx_my_logins(); raise exception 'anon durfte'; exception when insufficient_privilege then null; end $$;
reset role;
\echo nx_my_security ok
