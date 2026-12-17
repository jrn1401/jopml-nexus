#!/usr/bin/env bash
# Lokaler SQL-Test für nx_extensions.sql (Erweitern + Automatisierungen) gegen ein frisches PostgreSQL (16+).
# Aufruf: bash supabase/tests/run-extensions.sh   (braucht psql/createdb; Datenbank „nx_ext_test“ wird neu angelegt)
set -euo pipefail
cd "$(dirname "$0")/.."
DB=${DB:-nx_ext_test}
dropdb --if-exists "$DB" && createdb "$DB"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f tests/supabase_stub.sql >/dev/null 2>&1 || { echo "Supabase-Ersatz fehlgeschlagen"; exit 1; }
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f tests/extensions_stub.sql >/dev/null
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f migrations/nx_extensions.sql >/dev/null
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f migrations/nx_extensions.sql >/dev/null   # mehrfach ausführbar
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f tests/nx_extensions.test.sql
