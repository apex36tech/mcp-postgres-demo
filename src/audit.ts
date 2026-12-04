/**
 * Layer 4 of 4: an audit line per run_query and explain_query, written to stdout
 * as one JSON line (Cloud Logging keeps it). Never the result data, never an IP.
 */
import { createHash } from "node:crypto";

export type Outcome = "ok" | `refused:${string}` | "timeout" | "error" | "rate_limited";

export function audit(entry: { tool: string; sql: string; rows: number; durationMs: number; outcome: Outcome; caller?: string }) {
  const line = {
    ts: new Date().toISOString(),
    tool: entry.tool,
    sql_sha256: createHash("sha256").update(entry.sql).digest("hex"),
    rows: entry.rows,
    duration_ms: Math.round(entry.durationMs),
    outcome: entry.outcome,
    ...(entry.caller ? { caller: entry.caller } : {}),
  };
  // stdout is the MCP channel in stdio mode, so audit lines go to stderr there.
  (process.env.MCP_TRANSPORT === "stdio" ? process.stderr : process.stdout).write(`${JSON.stringify(line)}\n`);
}
