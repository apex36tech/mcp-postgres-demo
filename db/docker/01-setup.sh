#!/usr/bin/env bash
# Local and CI only. Runs db/apex36-labs-setup.sql (the single source of truth) as the
# non-superuser owner neondb_owner, with throwaway local passwords for the placeholders.
set -euo pipefail
sed -e "s/<migrator-password>/local-migrator/" \
    -e "s/<readonly-password>/local-readonly/" \
    -e "s/<support-password>/local-support/" \
    -e "s/<ledger-password>/local-ledger/" \
    /setup/apex36-labs-setup.sql \
  | psql -v ON_ERROR_STOP=1 --username neondb_owner --dbname neondb

# "Ask your database": the spend ledger and its login (db/ask-setup.sql), with a throwaway password.
sed -e "s/<ask-password>/local-ask/" /setup/ask-setup.sql \
  | psql -v ON_ERROR_STOP=1 --username neondb_owner --dbname neondb
