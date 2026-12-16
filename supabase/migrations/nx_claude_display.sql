-- JOPML Nexus – Display-Schlüssel (nur lesen) für die App-Zentrale.
-- Ein Display (z. B. das Claude-Status-Display) liest Status, Kennzahlen, Prozesse und die letzten Hinweise
-- einer App über GET nx-apps/status. Der Schlüssel hat nur das Recht „display“: er kann sich nicht anmelden
-- (/connect), keinen Heartbeat senden und keine Befehle sehen.
-- Idempotent: kann mehrfach ausgeführt werden.

-- 1) Display-Schlüssel erzeugen (Klartext nur im Rückgabewert). Rotiert nicht selbst, läuft nicht ab,
--    widerrufen wie jeder andere Schlüssel unter App › Schlüssel.
create or replace function public.nx_app_display_key(p_app uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.nx_app_mine(p_app) then raise exception 'nicht erlaubt'; end if;
  if (select count(*) from public.nx_app_keys where app_id = p_app and kind = 'connect' and 'display' = any(scopes) and revoked_at is null) >= 10 then
    raise exception 'Höchstens 10 aktive Display-Schlüssel pro App';
  end if;
  return public.nx_app_issue_connect(p_app, auth.uid(), array['display']::text[], false);
end $$;
revoke all on function public.nx_app_display_key(uuid) from public, anon;
grant execute on function public.nx_app_display_key(uuid) to authenticated;

-- 2) Rotation des Verbindungsschlüssels darf Display-Schlüssel weder als Vorlage nehmen noch ablaufen lassen.
create or replace function public.nx_app_key_rotate(p_app uuid, p_scopes text[] default null, p_grace_hours int default 24)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s text[]; a boolean;
begin
  if not public.nx_app_mine(p_app) then raise exception 'nicht erlaubt'; end if;
  select coalesce(p_scopes, scopes), auto_rotate into s, a from public.nx_app_keys
   where app_id = p_app and kind = 'connect' and not ('display' = any(scopes)) order by created_at desc limit 1;
  s := coalesce(s, p_scopes, '{heartbeat,logs,data,commands}');
  if not public.nx_app_scopes_ok(s) then raise exception 'Ungültige Rechte'; end if;
  update public.nx_app_keys set expires_at = least(coalesce(expires_at, 'infinity'), now() + make_interval(hours => greatest(0, least(coalesce(p_grace_hours, 24), 168))))
   where app_id = p_app and kind = 'connect' and revoked_at is null and not ('display' = any(scopes));
  return public.nx_app_issue_connect(p_app, auth.uid(), s, coalesce(a, true));
end $$;
revoke all on function public.nx_app_key_rotate(uuid, text[], integer) from public, anon;
grant execute on function public.nx_app_key_rotate(uuid, text[], integer) to authenticated;
