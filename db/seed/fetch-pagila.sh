#!/usr/bin/env bash
# Downloads Pagila at a pinned commit, checks sha256, and rewrites it for the
# `pagila` schema and a non-superuser owner. No data is committed to this repo.
set -euo pipefail

COMMIT=6ea53f812254c91a602f61c0ef62beca3fa676b1   # tag pagila-v4.1.2
BASE="https://raw.githubusercontent.com/devrimgunduz/pagila/$COMMIT"
DIR="$(cd "$(dirname "$0")" && pwd)/.cache"
mkdir -p "$DIR"

# Recorded on the first download (4 Dec 2026). Any later mismatch fails the script.
EXPECTED="071ee940a73c8f4fad2997185788065291607e2c55559e3747959e8275391536  pagila-schema.sql
a88efa94c7ae8bc9cf55def4efc9f164d064d5b9cd93f11719ba3b5ace1602f7  pagila-data.sql
dcc10ac50b94172e627f7a5ec9c08f9e4568e6dd51a952f96ec09506f70163fb  LICENSE.txt"

for f in pagila-schema.sql pagila-data.sql LICENSE.txt; do
  [ -s "$DIR/$f" ] || curl -sfSL -o "$DIR/$f" "$BASE/$f"
done

if command -v sha256sum >/dev/null; then SHA="sha256sum"; else SHA="shasum -a 256"; fi
(cd "$DIR" && echo "$EXPECTED" | $SHA -c --quiet -) || { echo "sha256 mismatch: Pagila files changed upstream" >&2; exit 1; }

# The transform. Perl instead of sed so it behaves the same on macOS and Linux
# (BSD sed has no \b). The last rule puts pgvector's type and operator class back
# on `public`, where the extension lives.
transform() {
  perl -ne '
    next if /OWNER TO postgres/;
    next if /CREATE EXTENSION IF NOT EXISTS vector/;
    next if /COMMENT ON EXTENSION vector/;
    next if /COMMENT ON SCHEMA public/;
    next if /^(REVOKE|GRANT) .* ON SCHEMA public /;   # these would undo the lock the setup SQL puts on schema public
    s/\bpublic\./pagila./g;
    s/pagila\.vector/public.vector/g;
    print;
  ' "$1" > "$2"
}
transform "$DIR/pagila-schema.sql" "$DIR/schema.pagila.sql"
transform "$DIR/pagila-data.sql"   "$DIR/data.pagila.sql"
echo "Pagila ready in $DIR (schema.pagila.sql, data.pagila.sql)"
