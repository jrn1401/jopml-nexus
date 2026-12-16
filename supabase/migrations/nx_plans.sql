-- JOPML Nexus – Tarife & Limits (Mindmap: „Admin stellt ein und begrenzt“, „Abo-Modelle und aufsteigen“,
-- „Schutz gegen Fluten“). Der Admin legt Tarife an (z. B. Basis, Unterstützer, Pro) und ordnet Nutzern einen
-- Tarif zu (optional befristet). Die Schutz-Trigger lesen ihre Obergrenzen jetzt aus dem Tarif statt fester Zahlen.
-- Neu: Flutschutz – höchstens N neue Einträge pro Minute und Konto (über alle Bereiche).
-- Bezahlung ist NICHT eingebaut: Ein späteres Abo (oder eine Spende) setzt nur den Tarif.
-- -1 = unbegrenzt. Fehlt ein Wert im Tarif, gilt der Standard-Tarif, danach der feste Ersatzwert.
-- Mehrfach ausführbar. Braucht cc_is_admin().

create table if not exists public.nx_plans (
  key text primary key check (key ~ '^[a-z][a-z0-9-]{1,30}$'),
  name text not null check (char_length(name) between 1 and 40),
  description text not null default '' check (char_length(description) <= 500),
  price_note text check (char_length(price_note) <= 80),
  limits jsonb not null default '{}' check (jsonb_typeof(limits) = 'object' and pg_column_size(limits) < 4000),
  is_default boolean not null default false,
  public boolean not null default true,
  sort int not null default 0,
  updated_at timestamptz not null default now()
);
create unique index if not exists nx_plans_one_default on public.nx_plans(is_default) where is_default;

create table if not exists public.nx_user_plans (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan_key text not null references public.nx_plans(key) on update cascade,
  until timestamptz,
  note text not null default '' check (char_length(note) <= 200),
  set_by uuid,
  updated_at timestamptz not null default now()
);

create table if not exists public.nx_write_rate (
  user_id uuid primary key,
  win timestamptz not null default now(),
  hits int not null default 0
);

alter table public.nx_plans enable row level security;
alter table public.nx_user_plans enable row level security;
alter table public.nx_write_rate enable row level security;
revoke all on public.nx_plans, public.nx_user_plans, public.nx_write_rate from anon, authenticated;

-- Startwerte (entsprechen den bisherigen festen Grenzen; bestehende Tarife bleiben unverändert)
insert into public.nx_plans(key, name, description, price_note, limits, is_default, sort) values
  ('basis', 'Basis', 'Alle Funktionen, faire Grenzen für alle.', 'kostenlos',
   '{"tasks":500,"events":50,"event_items":3000,"sites":10,"drawings":300,"ki_links":10,"writes_per_min":120}', true, 0),
  ('unterstuetzer', 'Unterstützer', 'Für alle, die Nexus mit einer Spende unterstützen: doppelte Grenzen, mehr KI.', 'Spende',
   '{"tasks":1000,"events":100,"event_items":6000,"sites":20,"drawings":600,"ki_links":20,"writes_per_min":200,"ai_requests":200}', false, 1),
  ('pro', 'Pro', 'Für Vereine, Veranstalter und Teams.', 'später als Abo',
   '{"tasks":5000,"events":500,"event_items":30000,"sites":50,"drawings":3000,"ki_links":30,"writes_per_min":400,"ai_requests":1000}', false, 2)
on conflict (key) do nothing;

-- Tarif eines Nutzers (abgelaufene Zuordnung zählt nicht mehr)
create or replace function public.nx_plan_of(p_uid uuid) returns public.nx_plans
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select p from public.nx_user_plans u join public.nx_plans p on p.key = u.plan_key
      where u.user_id = p_uid and (u.until is null or u.until > now())),
    (select p from public.nx_plans p where p.is_default limit 1))
$$;

create or replace function public.nx_limit(p_uid uuid, p_key text, p_fallback int) returns int
language plpgsql stable security definer set search_path = '' as $$
declare p public.nx_plans := public.nx_plan_of(p_uid); v text;
begin
  v := p.limits ->> p_key;
  if v is null then v := (select d.limits ->> p_key from public.nx_plans d where d.is_default limit 1); end if;
  return coalesce(v::int, p_fallback);
exception when others then return p_fallback;
end $$;

-- Grenze prüfen: Anzahl vorhandener Einträge gegen Tarif
create or replace function public.nx_check_limit(p_uid uuid, p_key text, p_fallback int, p_count bigint, p_what text) returns void
language plpgsql stable security definer set search_path = '' as $$
declare lim int := public.nx_limit(p_uid, p_key, p_fallback);
begin
  if lim >= 0 and p_count >= lim then
    raise exception 'Limit erreicht: höchstens % % in deinem Tarif „%“', lim, p_what, (public.nx_plan_of(p_uid)).name
      using hint = 'Mehr Platz gibt es mit einem höheren Tarif (Einstellungen › Mein Tarif).';
  end if;
end $$;

-- Flutschutz: neue Einträge pro Minute und Konto
create or replace function public.nx_flood(p_uid uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare lim int; n int;
begin
  if p_uid is null then return; end if;
  lim := public.nx_limit(p_uid, 'writes_per_min', 120);
  if lim < 0 then return; end if;
  insert into public.nx_write_rate as r (user_id, win, hits) values (p_uid, date_trunc('minute', now()), 1)
  on conflict (user_id) do update set
    hits = case when r.win = date_trunc('minute', now()) then r.hits + 1 else 1 end,
    win = date_trunc('minute', now())
  returning hits into n;
  if n > lim then raise exception 'Zu viele neue Einträge in kurzer Zeit (max. % pro Minute) – bitte kurz warten', lim; end if;
end $$;

revoke all on function public.nx_plan_of(uuid) from public, anon, authenticated;
revoke all on function public.nx_limit(uuid, text, int) from public, anon, authenticated;
revoke all on function public.nx_check_limit(uuid, text, int, bigint, text) from public, anon, authenticated;
revoke all on function public.nx_flood(uuid) from public, anon, authenticated;

-- Schutz-Trigger: gleiche Logik wie bisher, Grenzen jetzt aus dem Tarif + Flutschutz
create or replace function public._nx_tasks_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.owner_id := auth.uid();
  if new.owner_id is null then raise exception 'not_signed_in'; end if;
  if tg_op = 'INSERT' then
    perform public.nx_flood(new.owner_id);
    perform public.nx_check_limit(new.owner_id, 'tasks', 500, (select count(*) from public.nx_tasks where owner_id = new.owner_id), 'Aufgaben');
  end if;
  new.done_at := case when new.done then coalesce(new.done_at, now()) end;
  return new;
end $$;

create or replace function public._nx_events_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.owner_id := auth.uid();
  if new.owner_id is null then raise exception 'not_signed_in'; end if;
  if tg_op = 'INSERT' then
    perform public.nx_flood(new.owner_id);
    perform public.nx_check_limit(new.owner_id, 'events', 50, (select count(*) from public.nx_events where owner_id = new.owner_id), 'Events');
  end if;
  if new.nx_project_id is not null and not exists (select 1 from public.nx_projects p where p.id = new.nx_project_id and p.owner_id = new.owner_id) then raise exception 'Projekt gehört nicht dir'; end if;
  if length(new.tickets::text) > 20000 then raise exception 'Ticketdaten zu groß'; end if;
  new.updated_at := now();
  return new;
end $$;

create or replace function public._nx_event_items_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.owner_id := auth.uid();
  if new.owner_id is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from public.nx_events e where e.id = new.event_id and e.owner_id = new.owner_id) then raise exception 'Event gehört nicht dir'; end if;
  if tg_op = 'INSERT' then
    perform public.nx_flood(new.owner_id);
    perform public.nx_check_limit(new.owner_id, 'event_items', 3000, (select count(*) from public.nx_event_items where owner_id = new.owner_id), 'Einträge in Events');
  end if;
  return new;
end $$;

create or replace function public._nx_sites_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.owner_id := auth.uid();
    if coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then raise exception 'Websites gibt es nur mit Google-Konto'; end if;
    perform public.nx_flood(new.owner_id);
    perform public.nx_check_limit(new.owner_id, 'sites', 10, (select count(*) from public.nx_sites where owner_id = new.owner_id), 'Websites');
  else new.owner_id := old.owner_id; new.views := old.views; end if;
  new.html := regexp_replace(new.html, '<\s*(/?)\s*(script|iframe|object|embed|base|meta|form|link)\y', '<\1x-blocked', 'gi');
  new.html := regexp_replace(new.html, '\son[a-z]+\s*=\s*("[^"]*"|''[^'']*''|[^\s>]+)', '', 'gi');
  new.html := regexp_replace(new.html, 'javascript:', '', 'gi');
  new.updated_at := now();
  return new;
end $$;

-- Zeichnungen: eigener zusätzlicher Trigger (der bestehende nx_drawings_guard bleibt unverändert)
create or replace function public._nx_drawings_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then return new; end if; -- Dienste/Server
  perform public.nx_flood(uid);
  perform public.nx_check_limit(new.owner_id, 'drawings', 300, (select count(*) from public.nx_drawings where owner_id = new.owner_id and deleted_at is null), 'Zeichnungen');
  return new;
end $$;
drop trigger if exists nx_drawings_limit on public.nx_drawings;
create trigger nx_drawings_limit before insert on public.nx_drawings for each row execute function public._nx_drawings_limit();

-- Eigener Tarif + Verbrauch (für „Mein Tarif“ in den Einstellungen)
create or replace function public.nx_my_plan() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid(); p public.nx_plans; u public.nx_user_plans;
begin
  if uid is null then raise exception 'Bitte anmelden'; end if;
  p := public.nx_plan_of(uid);
  select * into u from public.nx_user_plans where user_id = uid;
  return jsonb_build_object(
    'plan', jsonb_build_object('key', p.key, 'name', p.name, 'description', p.description, 'price_note', p.price_note),
    'until', case when u.until > now() then u.until end,
    'limits', jsonb_build_object(
      'tasks', public.nx_limit(uid, 'tasks', 500), 'events', public.nx_limit(uid, 'events', 50),
      'event_items', public.nx_limit(uid, 'event_items', 3000), 'sites', public.nx_limit(uid, 'sites', 10),
      'drawings', public.nx_limit(uid, 'drawings', 300), 'ki_links', public.nx_limit(uid, 'ki_links', 10),
      'writes_per_min', public.nx_limit(uid, 'writes_per_min', 120), 'ai_requests', public.nx_limit(uid, 'ai_requests', -2)),
    'used', jsonb_build_object(
      'tasks', (select count(*) from public.nx_tasks where owner_id = uid),
      'events', (select count(*) from public.nx_events where owner_id = uid),
      'event_items', (select count(*) from public.nx_event_items where owner_id = uid),
      'sites', (select count(*) from public.nx_sites where owner_id = uid),
      'drawings', (select count(*) from public.nx_drawings where owner_id = uid and deleted_at is null)),
    'plans', (select coalesce(jsonb_agg(jsonb_build_object('key', x.key, 'name', x.name, 'description', x.description, 'price_note', x.price_note, 'limits', x.limits) order by x.sort), '[]')
              from public.nx_plans x where x.public));
end $$;

-- Admin: Tarife lesen/speichern/löschen, Nutzern zuordnen
create or replace function public.nx_admin_plans() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.cc_is_admin() then raise exception 'Nur für Admins'; end if;
  return jsonb_build_object(
    'plans', (select coalesce(jsonb_agg(to_jsonb(p) || jsonb_build_object('users', (select count(*) from public.nx_user_plans u where u.plan_key = p.key and (u.until is null or u.until > now()))) order by p.sort), '[]') from public.nx_plans p),
    'assignments', (select coalesce(jsonb_agg(jsonb_build_object('user_id', u.user_id, 'email', a.email, 'plan_key', u.plan_key, 'until', u.until, 'note', u.note, 'updated_at', u.updated_at) order by u.updated_at desc), '[]')
                    from public.nx_user_plans u join auth.users a on a.id = u.user_id));
end $$;

create or replace function public.nx_admin_plan_save(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare k text; v jsonb; allowed text[] := array['tasks','events','event_items','sites','drawings','ki_links','writes_per_min','ai_requests'];
begin
  if not public.cc_is_admin() then raise exception 'Nur für Admins'; end if;
  for k, v in select * from jsonb_each(coalesce(p->'limits', '{}')) loop
    if not k = any(allowed) then raise exception 'Unbekannte Grenze: %', k; end if;
    if jsonb_typeof(v) <> 'number' or (v::text)::numeric <> trunc((v::text)::numeric) or (v::text)::numeric < -1 or (v::text)::numeric > 10000000 then
      raise exception 'Grenze % muss eine ganze Zahl ≥ -1 sein (-1 = unbegrenzt)', k; end if;
  end loop;
  if coalesce((p->>'is_default')::boolean, false) then update public.nx_plans set is_default = false where is_default and key <> p->>'key'; end if;
  insert into public.nx_plans(key, name, description, price_note, limits, is_default, public, sort, updated_at)
  values (p->>'key', p->>'name', coalesce(p->>'description', ''), nullif(p->>'price_note', ''), coalesce(p->'limits', '{}'),
          coalesce((p->>'is_default')::boolean, false), coalesce((p->>'public')::boolean, true), coalesce((p->>'sort')::int, 0), now())
  on conflict (key) do update set name = excluded.name, description = excluded.description, price_note = excluded.price_note,
    limits = excluded.limits, is_default = excluded.is_default, public = excluded.public, sort = excluded.sort, updated_at = now();
  if not exists (select 1 from public.nx_plans where is_default) then raise exception 'Ein Tarif muss Standard sein'; end if;
end $$;

create or replace function public.nx_admin_plan_delete(p_key text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.cc_is_admin() then raise exception 'Nur für Admins'; end if;
  if exists (select 1 from public.nx_plans where key = p_key and is_default) then raise exception 'Der Standard-Tarif kann nicht gelöscht werden'; end if;
  if exists (select 1 from public.nx_user_plans where plan_key = p_key) then raise exception 'Tarif ist noch Nutzern zugeordnet'; end if;
  delete from public.nx_plans where key = p_key;
end $$;

-- Zuordnen per E-Mail (oder Nutzer-ID). p_plan null = zurück auf Standard.
create or replace function public.nx_admin_plan_assign(p_user text, p_plan text, p_until timestamptz default null, p_note text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid; pl public.nx_plans;
begin
  if not public.cc_is_admin() then raise exception 'Nur für Admins'; end if;
  select id into uid from auth.users where id::text = p_user or lower(email) = lower(trim(p_user)) limit 1;
  if uid is null then raise exception 'Nutzer nicht gefunden'; end if;
  if p_plan is null then delete from public.nx_user_plans where user_id = uid; return jsonb_build_object('ok', true, 'plan', null); end if;
  select * into pl from public.nx_plans where key = p_plan;
  if pl.key is null then raise exception 'Tarif unbekannt'; end if;
  insert into public.nx_user_plans(user_id, plan_key, until, note, set_by) values (uid, p_plan, p_until, left(coalesce(p_note, ''), 200), auth.uid())
  on conflict (user_id) do update set plan_key = excluded.plan_key, until = excluded.until, note = excluded.note, set_by = excluded.set_by, updated_at = now();
  return jsonb_build_object('ok', true, 'user_id', uid, 'plan', p_plan);
end $$;

revoke all on function public.nx_my_plan() from public, anon;
revoke all on function public.nx_admin_plans() from public, anon;
revoke all on function public.nx_admin_plan_save(jsonb) from public, anon;
revoke all on function public.nx_admin_plan_delete(text) from public, anon;
revoke all on function public.nx_admin_plan_assign(text, text, timestamptz, text) from public, anon;
grant execute on function public.nx_my_plan() to authenticated;
grant execute on function public.nx_admin_plans() to authenticated;
grant execute on function public.nx_admin_plan_save(jsonb) to authenticated;
grant execute on function public.nx_admin_plan_delete(text) to authenticated;
grant execute on function public.nx_admin_plan_assign(text, text, timestamptz, text) to authenticated;

-- KI-Anfragen pro Tag: eigene Nutzer-Grenze (jopml_ai_limits) > Tarif (ai_requests) > globale Einstellung.
-- Sonst unverändert gegenüber der bisherigen Fassung.
create or replace function public.jopml_ai_policy(p_user uuid)
returns table(daily_requests integer, max_answer integer, daily_tokens integer, tokens_used bigint)
language plpgsql security definer set search_path = '' as $$
begin
  return query
    select coalesce(l.daily_limit, nullif(public.nx_limit(p_user, 'ai_requests', -2), -2), s.daily_requests), coalesce(l.max_answer, s.max_answer), coalesce(l.daily_tokens, s.daily_tokens),
           coalesce((select x.tokens from public.jopml_ai_usage x where x.user_id = p_user and x.day = current_date), 0)
    from public.jopml_ai_settings s left join public.jopml_ai_limits l on l.user_id = p_user where s.id = 1;
end $$;

create or replace function public.jopml_ai_hit(p_user uuid, p_user_limit integer default 60, p_global_limit integer default 2000)
returns integer language plpgsql security definer set search_path = '' as $$
declare u integer; g integer; lim integer; tl integer; tu bigint; gl integer; gt bigint; gtu bigint;
begin
  select coalesce(l.daily_limit, nullif(public.nx_limit(p_user, 'ai_requests', -2), -2), s.daily_requests), coalesce(l.daily_tokens, s.daily_tokens), s.global_requests, s.global_tokens
    into lim, tl, gl, gt from public.jopml_ai_settings s left join public.jopml_ai_limits l on l.user_id = p_user where s.id = 1;
  lim := coalesce(lim, p_user_limit);
  gl := coalesce(gl, p_global_limit);
  select coalesce(x.tokens, 0) into tu from public.jopml_ai_usage x where x.user_id = p_user and x.day = current_date;
  if tl is not null and tl >= 0 and coalesce(tu, 0) >= tl then raise exception 'token_limited'; end if;
  if gt is not null and gt >= 0 then
    select coalesce(sum(l.tokens), 0) into gtu from public.jopml_ai_log l where l.day = current_date;
    if gtu >= gt then raise exception 'rate_limited_global'; end if;
  end if;
  insert into public.jopml_ai_global as t (day, hits) values (current_date, 1)
    on conflict (day) do update set hits = t.hits + 1 returning hits into g;
  if gl >= 0 and g > gl then raise exception 'rate_limited_global'; end if;
  insert into public.jopml_ai_usage as t (user_id, day, hits) values (p_user, current_date, 1)
    on conflict (user_id, day) do update set hits = t.hits + 1 returning hits into u;
  if lim >= 0 and u > lim then raise exception 'rate_limited'; end if;
  return case when lim < 0 then 999999 else lim - u end;
end $$;
