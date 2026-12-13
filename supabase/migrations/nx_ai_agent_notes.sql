-- JOPML Nexus – KI-Netz: Nachrichtenkanal für Agenten (Claude im Chat ↔ Claude Code auf dem PC).
-- Beide nutzen denselben Agenten-Schlüssel nxg_ einer App. Notizen landen als Logs der App (Quelle „agent:<von>“)
-- und sind damit auch in Nexus › Apps sichtbar. Kein Löschen, keine Befehle, nur Text (max. 2000 Zeichen).
-- Braucht nx_ai_net.sql. Mehrfach ausführbar.

create index if not exists nx_app_logs_agent_notes on public.nx_app_logs(app_id, at desc) where source like 'agent:%';

-- Notiz schreiben. p_from: wer schreibt (z. B. claude-chat, claude-code), p_to: an wen (optional), p_ref: Bezug (z. B. PR #12)
create or replace function public.nx_ai_agent_note(p_key text, p_message text, p_from text default 'agent',
  p_to text default null, p_ref text default null, p_level text default 'info')
returns bigint language plpgsql security definer set search_path = '' as $$
declare k public.nx_ai_agent_keys := public.nx_ai_agent_auth(p_key, 'read'); nid bigint;
begin
  if coalesce(p_from, '') !~ '^[a-z0-9][a-z0-9._-]{0,29}$' then raise exception 'Absender ungültig (a-z, 0-9, . _ -)'; end if;
  if p_to is not null and p_to !~ '^[a-z0-9][a-z0-9._-]{0,29}$' then raise exception 'Empfänger ungültig'; end if;
  if char_length(trim(coalesce(p_message, ''))) = 0 then raise exception 'Nachricht leer'; end if;
  if char_length(p_message) > 2000 then raise exception 'Nachricht länger als 2000 Zeichen'; end if;
  if coalesce(p_level, 'info') not in ('info','warn','error') then raise exception 'Stufe ungültig'; end if;
  if (select count(*) from public.nx_app_logs where app_id = k.app_id and source like 'agent:%' and at > now() - interval '1 minute') >= 30 then
    raise exception 'Zu viele Notizen pro Minute';
  end if;
  insert into public.nx_app_logs(app_id, owner_id, level, source, message, data)
  values (k.app_id, k.owner_id, coalesce(p_level, 'info'), 'agent:' || p_from, p_message,
          jsonb_strip_nulls(jsonb_build_object('note', true, 'from', p_from, 'to', p_to, 'ref', left(p_ref, 200), 'key', k.prefix)))
  returning id into nid;
  return nid;
end $$;

-- Notizen lesen (neueste zuletzt). p_since: nur neuere; p_for: nur an diesen Empfänger oder an alle
create or replace function public.nx_ai_agent_notes(p_key text, p_since timestamptz default null, p_for text default null, p_limit int default 50)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare k public.nx_ai_agent_keys := public.nx_ai_agent_auth(p_key, 'read');
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'at', n.at, 'level', n.level, 'from', n.data->>'from',
      'to', n.data->>'to', 'ref', n.data->>'ref', 'message', n.message) order by n.at)
    from (select * from public.nx_app_logs l
           where l.app_id = k.app_id and l.source like 'agent:%' and coalesce((l.data->>'note')::boolean, false)
             and (p_since is null or l.at > p_since)
             and (p_for is null or l.data->>'to' is null or l.data->>'to' = p_for)
           order by l.at desc limit greatest(1, least(coalesce(p_limit, 50), 200))) n), '[]'::jsonb);
end $$;

revoke all on function public.nx_ai_agent_note(text,text,text,text,text,text) from public;
revoke all on function public.nx_ai_agent_notes(text,timestamptz,text,integer) from public;
grant execute on function public.nx_ai_agent_note(text,text,text,text,text,text) to anon, authenticated;
grant execute on function public.nx_ai_agent_notes(text,timestamptz,text,integer) to anon, authenticated;
