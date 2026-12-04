import type { Ctx } from "../context.js";
import { text, toolError } from "../context.js";
import { audit } from "../audit.js";
import { LIMIT_MESSAGE } from "../ratelimit.js";
import { DuplicateColumns, QueryTimeout, runGuarded } from "../db.js";

export async function runQuery(ctx: Ctx, sql: string, tool: "run_query" | "explain_query" = "run_query") {
  const started = performance.now();
  const g = await ctx.guardSql(sql);
  if (!g.ok) {
    audit({ tool, sql, rows: 0, durationMs: performance.now() - started, outcome: `refused:${g.reason}`, caller: ctx.caller });
    return toolError(`Refused: ${g.reason}. This server runs one read-only SELECT at a time.`);
  }
  try {
    const prefix = tool === "explain_query" ? "explain (format json)" : "";
    const r = await runGuarded(ctx.pool, ctx.cfg, g.normalised, prefix);
    audit({ tool, sql: g.normalised, rows: r.rowCount, durationMs: performance.now() - started, outcome: "ok", caller: ctx.caller });
    if (tool === "explain_query") return text({ sql: r.sql, plan: r.rows[0]?.["QUERY PLAN"] ?? r.rows });
    return text({ sql: r.sql, row_count: r.rowCount, truncated: r.truncated, rows: r.rows });
  } catch (e) {
    const timeout = e instanceof QueryTimeout;
    audit({ tool, sql: g.normalised, rows: 0, durationMs: performance.now() - started, outcome: timeout ? "timeout" : "error", caller: ctx.caller });
    if (e instanceof DuplicateColumns) return toolError(e.message);
    if ((e as { code?: string }).code === "53300") return toolError(LIMIT_MESSAGE);
    if (timeout) return toolError(`${e.message} Try a narrower query (fewer rows, a date range, or an index-friendly filter).`);
    return toolError(`The database returned an error: ${(e as Error).message}`);
  }
}
