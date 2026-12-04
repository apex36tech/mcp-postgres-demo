/** MCP server: tool, resource and prompt registration. Transports live in src/transports/. */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Ctx } from "./context.js";
import { describeTable } from "./tools/describe-table.js";
import { explainQuery } from "./tools/explain-query.js";
import { listTables } from "./tools/list-tables.js";
import { runQuery } from "./tools/run-query.js";
import { SCHEMA_OVERVIEW_URI, schemaOverview } from "./resources/schema-overview.js";

export const SERVER_INFO = { name: "mcp-postgres-demo", version: "0.1.0" };

const readOnlyHints = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

export function buildServer(ctx: Ctx): McpServer {
  const server = new McpServer(SERVER_INFO, {
    instructions:
      "Demo on sample data. Read-only access to Pagila, a sample DVD rental database. " +
      `Read ${SCHEMA_OVERVIEW_URI} first. Write one SELECT per run_query call and show the SQL you used. ` +
      "Rental dates run from 2022-02-14 to 2026-07-28, so use absolute date ranges inside that window.",
  });

  server.registerTool(
    "list_tables",
    { title: "List tables", description: "Lists the tables and views you can query, with approximate row counts and a one-line description.", annotations: readOnlyHints },
    async () => listTables(ctx),
  );

  server.registerTool(
    "describe_table",
    {
      title: "Describe a table",
      description: "Columns, types, primary and foreign keys, and up to 5 sample rows for one table or view.",
      inputSchema: { table: z.string().max(200).describe('Table name, for example "film" or "pagila.film"') },
      annotations: readOnlyHints,
    },
    async ({ table }) => describeTable(ctx, table),
  );

  server.registerTool(
    "run_query",
    {
      title: "Run a read-only query",
      description:
        "Runs one SELECT statement and returns the rows as JSON, the SQL that ran and whether the result was cut at the row limit. " +
        "Writes, multiple statements, locking and system tables are refused.",
      inputSchema: { sql: z.string().max(10_000).describe("One PostgreSQL SELECT statement") },
      annotations: readOnlyHints,
    },
    async ({ sql }) => runQuery(ctx, sql),
  );

  server.registerTool(
    "explain_query",
    {
      title: "Explain a query",
      description: "Returns the query plan (EXPLAIN, FORMAT JSON) for a SELECT without running it. ANALYZE is never used.",
      inputSchema: { sql: z.string().max(10_000).describe("One PostgreSQL SELECT statement") },
      annotations: readOnlyHints,
    },
    async ({ sql }) => explainQuery(ctx, sql),
  );

  server.registerResource(
    "schema-overview",
    SCHEMA_OVERVIEW_URI,
    { title: "Schema overview", description: "Tables, columns, keys and relationships of the sample database.", mimeType: "text/markdown" },
    async () => schemaOverview(ctx),
  );

  server.registerPrompt(
    "analyse-table",
    {
      title: "Analyse a table",
      description: "Look at a table, describe what it holds, and suggest 3 useful questions.",
      argsSchema: { table: z.string().max(200).describe("Table name") },
    },
    ({ table }) => ({
      messages: [{ role: "user", content: { type: "text", text: `Look at ${table}, describe what it holds, and suggest 3 useful questions.` } }],
    }),
  );

  return server;
}
