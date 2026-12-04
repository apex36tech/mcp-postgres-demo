import type { Ctx } from "../context.js";
import { text, toolError } from "../context.js";
import { columnsOf, keysOf } from "../catalog.js";
import { readOnly } from "../db.js";

/** The table name must match the allowlist exactly. No SQL is built from free input. */
export async function describeTable(ctx: Ctx, input: string) {
  const [schema, name] = input.includes(".") ? input.split(".", 2) : [ctx.cfg.allowedSchemas[0], input];
  const table = ctx.catalog.listed.find((t) => t.schema === schema && t.name === name);
  if (!table) return toolError(`Unknown table "${input}". Call list_tables to see the tables you can use.`);

  const ident = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const [columns, keys, sample] = await Promise.all([
    columnsOf(ctx.pool, ctx.cfg, table.schema, table.name),
    table.kind === "table" ? keysOf(ctx.pool, ctx.cfg, table.schema, table.name) : Promise.resolve([]),
    readOnly(ctx.pool, ctx.cfg.queryTimeoutMs, `select * from ${ident(table.schema)}.${ident(table.name)} limit 5`),
  ]);
  return text({ table: `${table.schema}.${table.name}`, kind: table.kind, description: table.note, columns, keys, sample_rows: sample });
}
