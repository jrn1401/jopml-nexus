#!/usr/bin/env bash
# Lokaler SQL-Test des KI-Netzes gegen ein frisches PostgreSQL (16+) mit Supabase-Ersatz.
# Aufruf: bash supabase/tests/run.sh   (braucht psql/createdb; Datenbank „nx_ai_test“ wird neu angelegt)
set -euo pipefail
cd "$(dirname "$0")/.."
DB=${DB:-nx_ai_test}
dropdb --if-exists "$DB" && createdb "$DB"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f tests/supabase_stub.sql >/dev/null 2>&1 || { echo "Supabase-Ersatz fehlgeschlagen"; exit 1; }
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f migrations/nx_ai_net.sql >/dev/null
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f migrations/nx_ai_net.sql >/dev/null   # mehrfach ausführbar
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f migrations/nx_ai_agent_notes.sql >/dev/null
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f migrations/nx_ai_agent_notes.sql >/dev/null
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f migrations/nx_ai_public.sql >/dev/null
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f migrations/nx_ai_public.sql >/dev/null   # mehrfach ausführbar
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f migrations/nx_ai_handoff.sql >/dev/null
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f migrations/nx_ai_handoff.sql >/dev/null   # mehrfach ausführbar
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f tests/nx_ai_net.test.sql
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f tests/nx_ai_public.test.sql
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f tests/nx_ai_handoff.test.sql
# KI-Schlüssel teilen (nx_ai_keys_share.sql) – braucht Vault-/Verbindungs-Ersatz
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f tests/keys_stub.sql >/dev/null
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f migrations/nx_ai_keys_share.sql >/dev/null
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f migrations/nx_ai_keys_share.sql >/dev/null   # mehrfach ausführbar
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f tests/nx_ai_keys_share.test.sql
# Tarife & Limits (nx_plans.sql)
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f tests/plans_stub.sql >/dev/null
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f migrations/nx_plans.sql >/dev/null
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f migrations/nx_plans.sql >/dev/null   # mehrfach ausführbar
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f tests/nx_plans.test.sql
# Persönlicher KI-Link (nx_mcp_links.sql) – eigene, frische Datenbank (Stubs überschneiden sich mit den Tarif-Stubs)
dropdb --if-exists "$DB" && createdb "$DB"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f tests/supabase_stub.sql >/dev/null 2>&1
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f migrations/nx_ai_net.sql >/dev/null
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f tests/mcp_stub.sql >/dev/null
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f migrations/nx_mcp_links.sql >/dev/null
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f migrations/nx_mcp_links.sql >/dev/null   # mehrfach ausführbar
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f tests/nx_mcp_links.test.sql
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f tests/nx_my_security.test.sql
