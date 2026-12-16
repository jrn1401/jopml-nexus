-- Konto-Sicherheit für alle Nutzer: eigene Anmeldungen (Gerät, Zeit, IP) lesen.
-- cc_login_log hat RLS ohne Policies (niemand liest direkt) – diese Funktion gibt nur die eigenen Zeilen heraus.
-- Mehrfach ausführbar.
create or replace function public.nx_my_logins() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('ts', x.ts, 'device', x.device, 'ip', x.ip,
    'new_device', not exists (select 1 from public.cc_login_log o where o.user_id = x.user_id and o.ua = x.ua and o.ts < x.ts)) order by x.ts desc), '[]'::jsonb)
  from (select l.ts, l.device, l.ip, l.ua, l.user_id from public.cc_login_log l
        where l.user_id = auth.uid() order by l.ts desc limit 30) x
$$;
revoke all on function public.nx_my_logins() from public, anon;
grant execute on function public.nx_my_logins() to authenticated;
