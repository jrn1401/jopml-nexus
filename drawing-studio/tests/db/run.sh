#!/usr/bin/env bash
# Spielt die Migration in eine frische lokale Postgres-Datenbank ein und führt die RLS-Tests aus.
# Voraussetzung: lokaler Postgres (psql), Aufruf als Nutzer mit createdb-Recht (z. B. postgres).
set -euo pipefail
cd "$(dirname "$0")"
DB=nx_draw_test_$$
PSQL=${PSQL:-psql}
createdb "$DB"
trap 'dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
$PSQL -q -v ON_ERROR_STOP=1 -d "$DB" -f supabase-stub.sql
$PSQL -q -v ON_ERROR_STOP=1 -d "$DB" -c "set client_min_messages=warning" -f ../../../supabase/migrations/nx_drawing_studio.sql
# Mehrfach ausführbar?
$PSQL -q -v ON_ERROR_STOP=1 -d "$DB" -c "set client_min_messages=warning" -f ../../../supabase/migrations/nx_drawing_studio.sql
$PSQL -q -v ON_ERROR_STOP=1 -d "$DB" -f rls.test.sql 2>&1 | grep -E "ok:|FEHLGESCHLAGEN|BESTANDEN|ERROR" 
