# Connect an AI assistant

Demo on sample data. These steps connect Claude Desktop, Claude Code or Cursor to Pagila, read only.

> Status (4 Dec 2026): **Claude Code is verified** against the hosted URL `https://mcp-postgres-demo.vercel.app/mcp` (it read the overview, listed tables, ran its own queries, and the server refused a DELETE). The stdio server was checked with the MCP SDK client against the local Docker database. Claude Desktop and Cursor are **not verified yet**: check each against the client's current docs and follow them exactly in a clean environment before listing them as tested.

## 1. Start the sample database

Needs Docker and Node 22.

```bash
git clone https://github.com/apex36tech/mcp-postgres-demo.git
cd mcp-postgres-demo
corepack enable && pnpm install && pnpm build
pnpm db:up      # Postgres 18 with the demo roles, on localhost:5433
pnpm db:seed    # downloads Pagila 4.1.2, checks it, loads it as labs_migrator
```

The connection string below uses the local read-only role:

```
postgresql://demo_readonly:local-readonly@localhost:5433/neondb
```

To use your own Postgres instead, create a read-only role first (see `db/apex36-labs-setup.sql`) and use that role's URL. Never give the server an owner or admin role.

## 2. Claude Code

```bash
claude mcp add pagila-demo \
  -e DATABASE_URL=postgresql://demo_readonly:local-readonly@localhost:5433/neondb \
  -- node /absolute/path/to/mcp-postgres-demo/dist/transports/stdio.js
```

Then run `claude`, type `/mcp` to check that `pagila-demo` is connected, and ask a question from `docs/demo-script.md`.

## 3. Claude Desktop

Settings, Developer, Edit Config. Add this to `claude_desktop_config.json` and restart Claude Desktop:

```json
{
  "mcpServers": {
    "pagila-demo": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-postgres-demo/dist/transports/stdio.js"],
      "env": {
        "DATABASE_URL": "postgresql://demo_readonly:local-readonly@localhost:5433/neondb"
      }
    }
  }
}
```

## 4. Cursor

Add this to `~/.cursor/mcp.json` (all projects) or `.cursor/mcp.json` (one project):

```json
{
  "mcpServers": {
    "pagila-demo": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-postgres-demo/dist/transports/stdio.js"],
      "env": {
        "DATABASE_URL": "postgresql://demo_readonly:local-readonly@localhost:5433/neondb"
      }
    }
  }
}
```

## 5. The hosted demo (no install)

The hosted endpoint is read only, has no sign-in, and allows 30 requests a minute per visitor. URL: `<set after the first deploy>/mcp`.

Only clients tested on the build day are listed here. To be filled in then, for example:

```bash
claude mcp add --transport http pagila-demo-hosted <URL>/mcp
```
