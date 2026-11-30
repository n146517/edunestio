#!/bin/sh
# Runs once on first start of an empty data volume (postgres image entrypoint).
# Mirrors database/apply-all.ps1: base scripts first, then modules in name order.
# The database itself is created by POSTGRES_DB, so 00_create_database.sql is skipped.
set -eu
DIR=/database
run() { echo "Applying $1"; psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f "$1"; }
for f in 01_schema 02_indexes 03_functions 04_procedures 05_views 06_seed_reference_data; do
  run "$DIR/$f.sql"
done
# Demo/test data is only loaded when requested (always on for local dev compose).
if [ "${LOAD_TEST_DATA:-true}" = "true" ]; then run "$DIR/07_test_data.sql"; fi
for f in $(ls "$DIR"/modules/*.sql | sort); do
  case "$f" in
    */99_demo_profile_data.sql) [ "${LOAD_TEST_DATA:-true}" = "true" ] || continue ;;
  esac
  run "$f"
done