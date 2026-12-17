-- Erweitern: aktivierte Apps/Skills/Plugins pro Konto und Automatisierungen (Auslöser → feste Aktionen).
-- Mehrfach ausführbar. Erst live einspielen, wenn jrn zugestimmt hat.
-- Sicherheit: jede Zeile gehört genau einem Konto (RLS owner_id = auth.uid()); Automatisierungen dürfen nur
-- zwei Aktionen ausführen (Benachrichtigung an sich selbst, Aufgabe für sich selbst) – keine Webhooks, keine Befehle.

-- ---------- Aktivierte Erweiterungen ----------
create table if not exists public.nx_my_extensions (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null check (kind in ('app', 'skill', 'plugin')),
  item_id text not null check (item_id ~ '^[a-z0-9][a-z0-9-]{1,40}$'),
  enabled boolean not null default true,
  permissions text[] not null default '{}',
  settings jsonb not null default '{}' check (jsonb_typeof(settings) = 'object' and pg_column_size(settings) < 32768),
  updated_at timestamptz not null default now(),
  primary key (owner_id, kind, item_id)
);
alter table public.nx_my_extensions enable row level security;
drop policy if exists nx_my_ext_own on public.nx_my_extensions;
create policy nx_my_ext_own on public.nx_my_extensions for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
revoke all on public.nx_my_extensions from anon, authenticated;
grant select, insert, update, delete on public.nx_my_extensions to authenticated;

-- ---------- Automatisierungen ----------
create table if not exists public.nx_automations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  trigger jsonb not null,
  actions jsonb not null,
  enabled boolean not null default true,
  next_run timestamptz,
  last_run timestamptz,
  last_status text,
  created_at timestamptz not null default now()
);
create index if not exists nx_automations_due on public.nx_automations (next_run) where enabled;
create index if not exists nx_automations_owner on public.nx_automations (owner_id);

create table if not exists public.nx_automation_runs (
  id bigint generated always as identity primary key,
  automation_id uuid not null references public.nx_automations(id) on delete cascade,
  owner_id uuid not null,
  at timestamptz not null default now(),
  status text not null,
  message text
);
create index if not exists nx_automation_runs_auto on public.nx_automation_runs (automation_id, at desc);

-- Nächster Lauf (Zeitzone Europe/Berlin). Arten: manual | interval {minutes ≥ 15} | daily {at "HH:MM"} | weekly {weekday 1–7 (Mo=1), at}
create or replace function public.nx_automation_next(p_trigger jsonb, p_from timestamptz default now())
returns timestamptz language plpgsql immutable set search_path = '' as $$
declare
  t text := p_trigger->>'type';
  loc timestamp := p_from at time zone 'Europe/Berlin';
  at_t time;
  cand timestamp;
  wd int;
begin
  if t = 'manual' then return null; end if;
  if t = 'interval' then return p_from + make_interval(mins => greatest(15, (p_trigger->>'minutes')::int)); end if;
  at_t := coalesce((p_trigger->>'at')::time, '08:00');
  if t = 'daily' then
    cand := date_trunc('day', loc) + at_t;
    if cand <= loc then cand := cand + interval '1 day'; end if;
    return cand at time zone 'Europe/Berlin';
  end if;
  if t = 'weekly' then
    wd := (p_trigger->>'weekday')::int;
    cand := date_trunc('day', loc) + at_t + make_interval(days => ((wd - extract(isodow from loc)::int) + 7) % 7);
    if cand <= loc then cand := cand + interval '7 days'; end if;
    return cand at time zone 'Europe/Berlin';
  end if;
  return null;
end $$;

-- Prüfung: nur bekannte Auslöser und höchstens 5 Aktionen der zwei erlaubten Arten. Gibt Fehlertext oder null zurück.
create or replace function public.nx_automation_problem(p_trigger jsonb, p_actions jsonb)
returns text language plpgsql immutable set search_path = '' as $$
declare a jsonb; t text := p_trigger->>'type';
begin
  if jsonb_typeof(p_trigger) <> 'object' or t is null or t not in ('manual', 'interval', 'daily', 'weekly') then return 'Unbekannter Auslöser'; end if;
  if t = 'interval' and coalesce((p_trigger->>'minutes') ~ '^\d{1,5}$', false) is not true then return 'Intervall in Minuten fehlt'; end if;
  if t = 'interval' and (p_trigger->>'minutes')::int < 15 then return 'Kürzester Takt sind 15 Minuten'; end if;
  if t in ('daily', 'weekly') and coalesce(p_trigger->>'at', '08:00') !~ '^([01]\d|2[0-3]):[0-5]\d$' then return 'Uhrzeit ungültig (HH:MM)'; end if;
  if t = 'weekly' and coalesce(p_trigger->>'weekday', '') !~ '^[1-7]$' then return 'Wochentag 1–7 fehlt'; end if;
  if jsonb_typeof(p_actions) <> 'array' or jsonb_array_length(p_actions) not between 1 and 5 then return '1 bis 5 Aktionen nötig'; end if;
  for a in select * from jsonb_array_elements(p_actions) loop
    if a->>'type' not in ('notify', 'task') then return 'Nur Benachrichtigung oder Aufgabe erlaubt'; end if;
    if length(coalesce(a->>'title', '')) not between 1 and 120 then return 'Jede Aktion braucht einen Titel (max. 120 Zeichen)'; end if;
    if length(coalesce(a->>'body', '')) > 1000 then return 'Text zu lang (max. 1000 Zeichen)'; end if;
    if a ? 'due_in_days' and coalesce(a->>'due_in_days', '') !~ '^\d{1,3}$' then return 'Fälligkeit in Tagen ungültig'; end if;
  end loop;
  return null;
end $$;

-- Vor dem Speichern: Besitzer festhalten, prüfen, Grenze 20 pro Konto, nächsten Lauf berechnen.
create or replace function public._nx_automation_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare p text;
begin
  if tg_op = 'UPDATE' then new.owner_id := old.owner_id; new.created_at := old.created_at; end if;
  p := public.nx_automation_problem(new.trigger, new.actions);
  if p is not null then raise exception 'automation_invalid: %', p using errcode = '22023'; end if;
  if tg_op = 'INSERT' and (select count(*) from public.nx_automations where owner_id = new.owner_id) >= 20 then
    raise exception 'automation_limit: höchstens 20 Automatisierungen pro Konto' using errcode = '54000';
  end if;
  if tg_op = 'INSERT' or new.trigger is distinct from old.trigger or (new.enabled and not old.enabled) then
    new.next_run := case when new.enabled then public.nx_automation_next(new.trigger, now()) end;
  elsif not new.enabled then new.next_run := null;
  else new.next_run := old.next_run; -- Nutzer dürfen next_run nicht selbst vorziehen
  end if;
  if tg_op = 'UPDATE' then new.last_run := old.last_run; new.last_status := old.last_status; end if;
  return new;
end $$;
drop trigger if exists nx_automation_guard on public.nx_automations;
create trigger nx_automation_guard before insert or update on public.nx_automations
  for each row when (current_setting('nx.automation_internal', true) is distinct from 'on') execute function public._nx_automation_guard();

alter table public.nx_automations enable row level security;
alter table public.nx_automation_runs enable row level security;
drop policy if exists nx_automations_own on public.nx_automations;
create policy nx_automations_own on public.nx_automations for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
drop policy if exists nx_automation_runs_own on public.nx_automation_runs;
create policy nx_automation_runs_own on public.nx_automation_runs for select to authenticated using (owner_id = (select auth.uid()));
revoke all on public.nx_automations, public.nx_automation_runs from anon, authenticated;
grant select, insert, update, delete on public.nx_automations to authenticated;
grant select on public.nx_automation_runs to authenticated;

-- Eine Automatisierung ausführen (nur intern). Schreibt ausschließlich Zeilen des Besitzers.
create or replace function public._nx_automation_exec(p_id uuid, p_manual boolean default false)
returns text language plpgsql security definer set search_path = '' as $$
declare r public.nx_automations; a jsonb; n int := 0; msg text;
begin
  select * into r from public.nx_automations where id = p_id for update skip locked;
  if not found then return 'gesperrt'; end if;
  -- Schutzregeln anderer Tabellen (z. B. Tarif-Grenzen) sehen den Besitzer als Aufrufer
  perform set_config('request.jwt.claims', json_build_object('sub', r.owner_id, 'role', 'authenticated')::text, true);
  begin
    for a in select * from jsonb_array_elements(r.actions) loop
      if a->>'type' = 'notify' then
        insert into public.nx_notifications (owner_id, kind, title, body, level, link)
        values (r.owner_id, 'automation', left(a->>'title', 120), left(coalesce(a->>'body', ''), 1000), 'info', '#/automationen');
      elsif a->>'type' = 'task' then
        insert into public.nx_tasks (owner_id, title, note, due)
        values (r.owner_id, left(a->>'title', 120), left(coalesce(a->>'body', ''), 1000),
                case when a ? 'due_in_days' then now() + make_interval(days => (a->>'due_in_days')::int) end);
      end if;
      n := n + 1;
    end loop;
    msg := format('%s Aktion(en) ausgeführt%s', n, case when p_manual then ' (manuell)' else '' end);
    insert into public.nx_automation_runs (automation_id, owner_id, status, message) values (r.id, r.owner_id, 'ok', msg);
  exception when others then
    msg := left(sqlerrm, 300);
    insert into public.nx_automation_runs (automation_id, owner_id, status, message) values (r.id, r.owner_id, 'fehler', msg);
  end;
  perform set_config('nx.automation_internal', 'on', true);
  update public.nx_automations set last_run = now(), last_status = msg,
    next_run = case when enabled and not p_manual then public.nx_automation_next(trigger, now()) else next_run end
  where id = r.id;
  perform set_config('nx.automation_internal', 'off', true);
  perform set_config('request.jwt.claims', '', true);
  return msg;
end $$;

-- Cron: fällige Automatisierungen (max. 200 je Lauf). Alte Läufe nach 30 Tagen weg.
create or replace function public.nx_automation_tick() returns int
language plpgsql security definer set search_path = '' as $$
declare i uuid; n int := 0;
begin
  for i in select id from public.nx_automations where enabled and next_run <= now() order by next_run limit 200 loop
    perform public._nx_automation_exec(i); n := n + 1;
  end loop;
  delete from public.nx_automation_runs where at < now() - interval '30 days';
  return n;
end $$;

-- „Jetzt ausführen“ für den Besitzer, höchstens einmal pro Minute.
create or replace function public.nx_automation_run_now(p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  if not exists (select 1 from public.nx_automations where id = p_id and owner_id = uid) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if exists (select 1 from public.nx_automation_runs where automation_id = p_id and at > now() - interval '1 minute') then
    raise exception 'rate_limited: bitte eine Minute warten' using errcode = '54000';
  end if;
  return public._nx_automation_exec(p_id, true);
end $$;

revoke all on function public._nx_automation_exec(uuid, boolean), public.nx_automation_tick(), public._nx_automation_guard() from public, anon, authenticated;
revoke all on function public.nx_automation_run_now(uuid) from public, anon;
grant execute on function public.nx_automation_run_now(uuid) to authenticated;
grant execute on function public.nx_automation_next(jsonb, timestamptz), public.nx_automation_problem(jsonb, jsonb) to authenticated;

do $$ begin
  if exists (select 1 from cron.job where jobname = 'nx_automation_5m') then perform cron.unschedule('nx_automation_5m'); end if;
  perform cron.schedule('nx_automation_5m', '*/5 * * * *', 'select public.nx_automation_tick()');
end $$;
