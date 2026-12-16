-- Übergabe / gemeinsames Arbeitsprotokoll (16.12.2026). Braucht nx_ai_net.sql. Mehrfach ausführbar.
-- Ist Claude, Gemini oder ChatGPT am Limit, hält die KI den Stand fest (Aufgabe, erledigt, nächster Schritt,
-- Dateien, Branch). Jede andere KI – auch die der Creator Suite im KI-Netz – macht genau dort weiter.
-- Schreiben: angemeldet (eigene Zeilen) oder per Agenten-Schlüssel nxg_ (Zeilen der Besitzerin der App).
-- Kein Löschen von außen; erledigte Übergaben räumt nx_ai_handoff_cleanup (täglich, Cron nx_ai_handoff_daily) nach 90 Tagen weg.

create table if not exists public.nx_ai_handoffs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  project text not null check (char_length(project) between 1 and 120),
  task text not null check (char_length(task) between 1 and 2000),
  done text check (char_length(done) <= 8000),
  next text check (char_length(next) <= 4000),
  files text[] not null default '{}' check (cardinality(files) <= 100),
  repo text check (repo is null or repo ~ '^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}/[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$'),
  branch text check (branch is null or char_length(branch) <= 200),
  from_agent text not null default 'mensch' check (from_agent ~ '^[a-z0-9][a-z0-9._-]{0,29}$'),
  reason text check (char_length(reason) <= 300),
  status text not null default 'offen' check (status in ('offen','übernommen','erledigt')),
  taken_by text check (taken_by is null or taken_by ~ '^[a-z0-9][a-z0-9._-]{0,29}$'),
  taken_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists nx_ai_handoffs_owner on public.nx_ai_handoffs(owner_id, status, created_at desc);
alter table public.nx_ai_handoffs enable row level security;
revoke all on public.nx_ai_handoffs from anon, authenticated;
grant select on public.nx_ai_handoffs to authenticated;
drop policy if exists nx_ai_handoffs_read on public.nx_ai_handoffs;
create policy nx_ai_handoffs_read on public.nx_ai_handoffs for select to authenticated using (owner_id = (select auth.uid()));

-- Gemeinsamer Kern: Eintrag anlegen (p_id null) oder fortschreiben
create or replace function public.nx_ai_handoff_write(p_owner uuid, p_id uuid, p jsonb, p_from text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare hid uuid; v_files text[];
begin
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Übergabe fehlt'; end if;
  if coalesce(p_from, '') !~ '^[a-z0-9][a-z0-9._-]{0,29}$' then raise exception 'Absender ungültig (a-z, 0-9, . _ -)'; end if;
  if jsonb_typeof(p->'files') = 'array' then
    select coalesce(array_agg(left(f, 300)), '{}') into v_files from jsonb_array_elements_text(p->'files') f;
  end if;
  if (select count(*) from public.nx_ai_handoffs where owner_id = p_owner and updated_at > now() - interval '1 minute') >= 20 then
    raise exception 'Zu viele Übergaben pro Minute';
  end if;
  if p_id is null then
    insert into public.nx_ai_handoffs(owner_id, project, task, done, next, files, repo, branch, from_agent, reason)
    values (p_owner, trim(p->>'project'), trim(p->>'task'), p->>'done', p->>'next', coalesce(v_files, '{}'),
            nullif(p->>'repo', ''), nullif(p->>'branch', ''), p_from, p->>'reason')
    returning id into hid;
  else
    update public.nx_ai_handoffs set
      done = coalesce(p->>'done', done), next = coalesce(p->>'next', next), files = coalesce(v_files, nx_ai_handoffs.files),
      branch = coalesce(nullif(p->>'branch', ''), branch), reason = coalesce(p->>'reason', reason),
      status = coalesce(p->>'status', status), from_agent = p_from,
      taken_by = case when p->>'status' = 'übernommen' then p_from else taken_by end,
      taken_at = case when p->>'status' = 'übernommen' then now() else taken_at end,
      updated_at = now()
     where id = p_id and owner_id = p_owner returning id into hid;
    if hid is null then raise exception 'Übergabe nicht gefunden'; end if;
  end if;
  return hid;
end $$;

-- Angemeldet (Nexus, KI-Chat, KI-Studio)
create or replace function public.nx_ai_handoff_save(p jsonb, p_id uuid default null, p_from text default 'mensch') returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  return public.nx_ai_handoff_write(public.nx_ai_google_uid(), p_id, p, p_from);
end $$;

-- Per Agenten-Schlüssel (Claude Code, Claude, Gemini CLI …): schreiben braucht „read“ (wie Notizen)
create or replace function public.nx_ai_agent_handoff_save(p_key text, p jsonb, p_id uuid default null, p_from text default 'agent') returns uuid
language plpgsql security definer set search_path = '' as $$
declare k public.nx_ai_agent_keys := public.nx_ai_agent_auth(p_key, 'read');
begin
  return public.nx_ai_handoff_write(k.owner_id, p_id, p, p_from);
end $$;

create or replace function public.nx_ai_agent_handoffs(p_key text, p_status text default 'offen', p_limit int default 20) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k public.nx_ai_agent_keys := public.nx_ai_agent_auth(p_key, 'read');
begin
  return coalesce((select jsonb_agg(to_jsonb(x) - 'owner_id' order by x.created_at desc)
    from (select * from public.nx_ai_handoffs where owner_id = k.owner_id and (p_status is null or status = p_status)
           order by created_at desc limit greatest(1, least(coalesce(p_limit, 20), 100))) x), '[]'::jsonb);
end $$;

revoke all on function public.nx_ai_handoff_write(uuid,uuid,jsonb,text) from public, anon, authenticated;
revoke all on function public.nx_ai_handoff_save(jsonb,uuid,text) from public, anon;
grant execute on function public.nx_ai_handoff_save(jsonb,uuid,text) to authenticated;
revoke all on function public.nx_ai_agent_handoff_save(text,jsonb,uuid,text) from public;
revoke all on function public.nx_ai_agent_handoffs(text,text,integer) from public;
grant execute on function public.nx_ai_agent_handoff_save(text,jsonb,uuid,text) to anon, authenticated;
grant execute on function public.nx_ai_agent_handoffs(text,text,integer) to anon, authenticated;

-- Aufräumen: erledigte Übergaben nach 90 Tagen, alles nach 365 Tagen
create or replace function public.nx_ai_handoff_cleanup() returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  delete from public.nx_ai_handoffs
   where (status = 'erledigt' and updated_at < now() - interval '90 days') or updated_at < now() - interval '365 days';
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.nx_ai_handoff_cleanup() from public, anon, authenticated;
select cron.unschedule('nx_ai_handoff_daily') where exists (select 1 from cron.job where jobname = 'nx_ai_handoff_daily');
select cron.schedule('nx_ai_handoff_daily', '17 3 * * *', 'select public.nx_ai_handoff_cleanup()');
