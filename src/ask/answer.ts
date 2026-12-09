// One question, start to finish: the model writes SQL, the guard checks it, a read-only login runs it, plain
// code picks the chart. At most one correction. Every step that touches a database or a model is passed in,
// so tests can swap them for fakes.
import type { Usage } from "./budget.js";
import { MAX_ATTEMPTS } from "./budget.js";
import type { Generate } from "./generate.js";
import { type Part, safeTitle, validParts } from "./pairs.js";
import { type Cell, type ChartKind, type Check, checksFor, isNumber, pickChart, toRows } from "./present.js";

export type Guard = (sql: string) => Promise<{ ok: true; normalised: string } | { ok: false; reason: string }>;
export type RunSql = (normalised: string) => Promise<{ rows: Record<string, unknown>[]; truncated: boolean }>;
/** Errors the runner raises for a query that ran too long. */
export class TimedOut extends Error {}

export type AskResult =
  | { status: "ok"; title: string; sql: string; parts: Part[]; columns: string[]; rows: Cell[][]; truncated: boolean; money: boolean; chart: ChartKind; checks: Check[]; ms: number }
  | { status: "refused"; sql: string; parts: Part[]; why: string; checks: Check[]; ms: number }
  | { status: "declined"; reason: string }
  | { status: "failed"; message: string; checks: Check[] };

export const DECLINED = "I can only answer questions about the rental shop's data, and I can only look at it, never change it.";
export const WRITE_WHY =
  "Only a single SELECT is allowed. This statement changes data, so it was refused before it reached the database. Nothing ran.";
const GAVE_UP = "I could not turn that into a safe query. Try asking it a different way.";
const TIMEOUT = "That question took longer than 5 seconds to answer, so it was stopped. Try a narrower question, such as a shorter date range.";
const DB_ERROR = "The database could not answer that. Try asking it a different way.";

export type Deps = { generate: Generate; guard: Guard; run: RunSql; timedOut: (e: unknown) => boolean };

const plainReason = (reason: string) =>
  /^only SELECT is allowed/.test(reason) ? WRITE_WHY : `Refused: ${reason}. Nothing ran.`;

export async function ask(deps: Deps, question: string): Promise<{ result: AskResult; usages: Usage[] }> {
  const usages: Usage[] = [];
  const started = performance.now();
  const ms = () => Math.round(performance.now() - started);
  let retry: { sql: string; error: string } | undefined;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const { out, usage } = await deps.generate(question, retry);
    usages.push(usage);
    if (!out.can_answer) return { result: { status: "declined", reason: out.reason.trim().slice(0, 200) || DECLINED }, usages };

    const sql = out.sql.trim();
    const parts = validParts(question, sql, out.parts);
    const last = attempt === MAX_ATTEMPTS;

    const g = await deps.guard(sql);
    if (!g.ok) {
      // A statement that changes data is the end of it. Anything else gets one correction.
      if (last || /^only SELECT is allowed/.test(g.reason)) {
        const why = last && !/^only SELECT is allowed/.test(g.reason) ? `${plainReason(g.reason)} ${GAVE_UP}` : plainReason(g.reason);
        return { result: { status: "refused", sql, parts, why, checks: checksFor("parser"), ms: ms() }, usages };
      }
      retry = { sql, error: g.reason };
      continue;
    }
    try {
      const r = await deps.run(g.normalised);
      const { columns, rows } = toRows(r.rows);
      return {
        result: { status: "ok", title: safeTitle(out.title) || "Result", sql, parts, columns, rows, truncated: r.truncated, money: out.money && columns.length > 0 && rows.every((row) => isNumber(row[row.length - 1])), chart: pickChart(columns, rows), checks: checksFor("ok"), ms: ms() },
        usages,
      };
    } catch (e) {
      if (deps.timedOut(e)) return { result: { status: "failed", message: TIMEOUT, checks: checksFor("limits") }, usages };
      if (last) return { result: { status: "failed", message: DB_ERROR, checks: checksFor("ok") }, usages };
      // The message can quote the model's own SQL back, so it goes to the model and never to the page.
      retry = { sql, error: (e as Error).message.slice(0, 300) };
    }
  }
  return { result: { status: "failed", message: GAVE_UP, checks: checksFor("ok") }, usages };
}
