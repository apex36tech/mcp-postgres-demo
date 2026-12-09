#!/usr/bin/env bash
# Deploys "Ask your database" (src/ask) as its own Vercel project, so the model key and the spend ledger never
# sit next to the MCP server. The staged copy has only api/ask.js, so /api/mcp and /healthz do not exist there.
# Usage (from the repo root, signed in to the Vercel team that owns the project):
#   scripts/deploy-ask.sh --global-config "$HOME/.vercel-apex36" --scope <team>
# Extra arguments go to `vercel deploy`. The project is named ask-database-demo; its environment variables
# (DATABASE_URL, LEDGER_DATABASE_URL, ASK_SHARED_SECRET, ANTHROPIC_API_KEY, LABS_IP_SALT, POOL_MAX=2) are set once
# in that project, never here.
set -euo pipefail
cd "$(dirname "$0")/.."
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
tar --exclude=node_modules --exclude=dist --exclude=.git --exclude=.vercel --exclude=api/mcp.js --exclude=api/healthz.js \
    --exclude='*.local' -cf - . | tar -xf - -C "$STAGE"
cp vercel.ask.json "$STAGE/vercel.json"
cd "$STAGE"
vercel link --yes --project ask-database-demo "$@" >/dev/null
vercel deploy --prod --yes "$@"
