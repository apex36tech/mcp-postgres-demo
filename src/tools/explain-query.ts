import type { Ctx } from "../context.js";
import { runQuery } from "./run-query.js";

/** EXPLAIN (FORMAT JSON) for a SELECT, never ANALYZE. The guard refuses ANALYZE in the input. */
export function explainQuery(ctx: Ctx, sql: string) {
  return runQuery(ctx, sql, "explain_query");
}
