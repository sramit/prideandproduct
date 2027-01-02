#!/bin/sh
# Checks the database rules on a throwaway local Postgres with stand-ins for Supabase's auth objects.
set -e
cd "$(dirname "$0")"
PG=/usr/lib/postgresql/16/bin; D=$(mktemp -d)
$PG/initdb -D "$D/data" -A trust >/dev/null
$PG/pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" start >/dev/null
trap '$PG/pg_ctl -D "$D/data" stop >/dev/null' EXIT
psql -h "$D" -d postgres -v ON_ERROR_STOP=1 -q -f rls.sql -v migration="../migrations/20270102000000_health.sql"
