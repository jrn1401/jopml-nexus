-- Launch-Check 12.12.2026: Härtung nach Supabase-Security-Advisor.
-- 1) Trigger-Funktionen mit SECURITY DEFINER sind über /rest/v1/rpc nicht sinnvoll aufrufbar, standen aber
--    für anon/authenticated frei. EXECUTE entziehen (Trigger feuern trotzdem: das Recht wird nur beim Anlegen geprüft).
-- 2) nx_log_error (öffentlich, auch ohne Anmeldung): Rate-Limit, damit Spam die 3000-Zeilen-Grenze nicht füllt
--    und echte Fehler verdrängt.
-- Einspielen: Supabase › SQL Editor (Projekt „jopml“). Mehrfach ausführbar.

do $$
declare f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef and p.prorettype = 'trigger'::regtype
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;

create or replace function public.nx_log_error(p jsonb)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  src text := coalesce(nullif(p->>'source', ''), 'web');
  clean_re constant text := '([0-9a-f]{32,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_.-]+|(sk|gsk|ghp|nfp|sbp|nvapi|cck)[-_][A-Za-z0-9_-]{8,}|AIza[0-9A-Za-z_-]{20,}|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})';
  msg text := left(regexp_replace(coalesce(p->>'message', ''), clean_re, '…', 'g'), 600);
  stack text := left(regexp_replace(coalesce(p->>'stack', ''), clean_re, '…', 'g'), 4000);
  rt text := left(regexp_replace(coalesce(p->>'route', ''), clean_re, '…', 'g'), 200);
  fp text;
  uid text := coalesce(auth.uid()::text, 'anon');
begin
  if src not in ('web', 'mobile', 'api', 'host') or length(msg) < 2 then return; end if;
  if (select count(*) from public.nx_errors) > 3000 then return; end if;
  -- Rate-Limit: höchstens 30 neue Fehlergruppen pro Minute insgesamt (Treffer auf bekannte Gruppen zählen nicht)
  if (select count(*) from public.nx_errors where first_seen > now() - interval '1 minute') >= 30 then
    update public.nx_errors set hits = hits + 1, last_seen = now()
     where fingerprint = md5(src || '|' || regexp_replace(msg, '[0-9]+', '#', 'g') || '|' || coalesce(regexp_replace(split_part(stack, E'\n', 2), ':[0-9]+:[0-9]+', '', 'g'), ''));
    return;
  end if;
  fp := md5(src || '|' || regexp_replace(msg, '[0-9]+', '#', 'g') || '|' || coalesce(regexp_replace(split_part(stack, E'\n', 2), ':[0-9]+:[0-9]+', '', 'g'), ''));
  insert into public.nx_errors as e (fingerprint, source, route, message, sample_stack, sample_context, app_version, users)
  values (fp, src, rt, msg, nullif(stack, ''),
    jsonb_strip_nulls(jsonb_build_object('ua', left(p->>'ua', 200), 'screen', left(p->>'screen', 40), 'status', left(p->>'status', 10), 'kind', left(p->>'kind', 40))),
    left(p->>'version', 30), array[uid])
  on conflict (fingerprint) do update set
    hits = e.hits + 1, last_seen = now(), route = excluded.route, app_version = coalesce(excluded.app_version, e.app_version),
    sample_stack = coalesce(excluded.sample_stack, e.sample_stack), sample_context = excluded.sample_context,
    users = case when uid = any(e.users) or array_length(e.users, 1) >= 50 then e.users else e.users || uid end,
    status = case when e.status = 'done' then 'open' else e.status end;
end $function$;
