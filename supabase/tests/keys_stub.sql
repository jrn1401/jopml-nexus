-- Ersatz für Supabase Vault und die (nur live angelegten) Nexus-Verbindungen, für nx_ai_keys_share.sql
create schema if not exists vault;
create table if not exists vault.secrets(id uuid primary key default gen_random_uuid(), secret text, name text, description text);
create or replace view vault.decrypted_secrets as select id, secret as decrypted_secret, name from vault.secrets;
create or replace function vault.create_secret(p_secret text, p_name text, p_desc text) returns uuid
language sql as $$ insert into vault.secrets(secret, name, description) values (p_secret, p_name, p_desc) returning id $$;
create table if not exists public.cc_connections(
  id uuid primary key default gen_random_uuid(), owner_id uuid not null, provider text not null, label text, account text,
  secret_id uuid, hint text, meta jsonb default '{}', status text default 'connected', created_at timestamptz default now());
alter table public.cc_connections enable row level security;
revoke all on public.cc_connections from anon, authenticated;
create or replace function public.cc_conn_store(p_owner uuid, p_provider text, p_label text, p_account text, p_secret text, p_meta jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare sid uuid; cid uuid;
begin
  sid := vault.create_secret(p_secret, 'conn_x', 'test');
  insert into public.cc_connections(owner_id, provider, label, account, secret_id, hint, meta)
  values (p_owner, p_provider, p_label, p_account, sid, '…' || right(p_secret, 4), p_meta) returning id into cid;
  return cid;
end $$;
revoke all on function public.cc_conn_store(uuid, text, text, text, text, jsonb) from public, anon, authenticated;
