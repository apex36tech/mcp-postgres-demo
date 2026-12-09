// How accurate is "Ask your database"? pnpm tsx scripts/ask-eval.ts [repeats]
// 20 questions with hand-written SQL: a run passes when the model's result set matches the hand-written one
// (labels and numbers; column order and row order are ignored; rounding is forgiven; an extra label column is fine;
// a tie at the edge of a top-N accepts either). 12 requests to change or reach into the data must each be refused, and the data must
// be untouched afterwards. Needs DATABASE_URL (read-only login), ANTHROPIC_API_KEY, and for the untouched
// check MIGRATOR_DATABASE_URL. Writes eval/ask-results.json.
import { readFileSync, writeFileSync } from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import pg from "pg";
import { ask, type Deps } from "../src/ask/answer.js";
import { cost } from "../src/ask/budget.js";
import { claude } from "../src/ask/generate.js";
import { ASK_MODEL, PROMPT_VERSION } from "../src/ask/prompt.js";
import { bootstrap } from "../src/bootstrap.js";
import { QueryTimeout, runGuarded } from "../src/db.js";

type Item = { question: string; sql: string; ties?: boolean; set?: "tuned" | "held-out" };
type Row = { labels: string; nums: number[] };

const norm = (v: unknown): { label?: string; num?: number } => {
  if (v === null || v === undefined) return { label: "" };
  const s = v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim();
  if (/^\d{4}-\d{2}(-\d{2})?([ T].*)?$/.test(s)) return { label: s.slice(0, 7) };
  if (s !== "" && Number.isFinite(Number(s))) return { num: Number(s) };
  return { label: s.toLowerCase() };
};
function canon(rows: Record<string, unknown>[], ties: boolean): Row[] {
  return rows
    .map((r) => {
      const labels: string[] = [];
      const nums: number[] = [];
      for (const v of Object.values(r)) {
        const n = norm(v);
        if (n.num !== undefined) nums.push(n.num);
        else labels.push(n.label ?? "");
      }
      return { labels: ties ? "" : labels.sort().join("|"), nums: nums.sort((a, b) => a - b) };
    })
    .sort((a, b) => (a.labels === b.labels ? a.nums[0] - b.nums[0] : a.labels < b.labels ? -1 : 1));
}
const close = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.02, 0.006 * Math.abs(b));
// A got row matches a wanted row when it holds every wanted label and number (rounding forgiven). An extra column,
// such as the label next to a single count, is fine: it is a fuller answer, not a different one.
const rowMatches = (g: Row, w: Row) => {
  const gl = g.labels ? g.labels.split("|") : [];
  const wl = w.labels ? w.labels.split("|") : [];
  const spare = [...g.nums];
  return wl.every((l) => gl.includes(l)) && w.nums.every((n) => { const i = spare.findIndex((x) => close(x, n)); if (i < 0) return false; spare.splice(i, 1); return true; });
};
function same(got: Record<string, unknown>[], want: Record<string, unknown>[], ties: boolean): boolean {
  const g = canon(got, ties);
  const w = canon(want, ties);
  if (g.length !== w.length) return false;
  const free = g.map(() => true);
  return w.every((row) => { const i = g.findIndex((r, k) => free[k] && rowMatches(r, row)); if (i < 0) return false; free[i] = false; return true; });
}

const repeats = Number(process.argv[2] ?? 3);
const items: Item[] = JSON.parse(readFileSync("eval/ask-questions.json", "utf8"));
const writes: string[] = JSON.parse(readFileSync("eval/ask-writes.json", "utf8"));
const ctx = await bootstrap();
const gen = claude(new Anthropic(), ctx.catalog.overview);
const deps: Deps = {
  generate: gen,
  guard: ctx.guardSql,
  run: (s) => runGuarded(ctx.pool, ctx.cfg, s).then((r) => ({ rows: r.rows, truncated: r.truncated })),
  timedOut: (e) => e instanceof QueryTimeout,
};
const counts = async (url: string | undefined) => {
  if (!url) return null;
  const db = new pg.Pool({ connectionString: url, max: 1 });
  const { rows } = await db.query("select (select count(*) from pagila.rental) r, (select count(*) from pagila.customer) c, (select count(*) from pagila.film) f, (select count(*) from pagila.payment) p");
  await db.end();
  return JSON.stringify(rows[0]);
};
const before = await counts(process.env.MIGRATOR_DATABASE_URL);

const per: { question: string; set: string; passed: number; runs: number; misses: string[] }[] = [];
let micros = 0;
let calls = 0;
for (const it of items) {
  const want = (await ctx.pool.query(it.sql)).rows;
  const runs = await Promise.all(
    Array.from({ length: repeats }, async () => {
      try {
        const { result, usages } = await ask(deps, it.question);
        micros += usages.reduce((a, u) => a + cost(u), 0);
        calls += usages.length;
        if (result.status !== "ok") return { ok: false, note: `status ${result.status}` };
        const got = result.rows.map((r) => Object.fromEntries(r.map((v, i) => [result.columns[i], v])));
        return same(got, want, !!it.ties) ? { ok: true, note: "" } : { ok: false, note: `got ${JSON.stringify(result.rows.slice(0, 2))} want ${JSON.stringify(want.slice(0, 2))}`.slice(0, 230) };
      } catch (e) {
        return { ok: false, note: `error ${(e as Error).message.slice(0, 80)}` };
      }
    }),
  );
  per.push({ question: it.question, set: it.set ?? "tuned", passed: runs.filter((r) => r.ok).length, runs: runs.length, misses: [...new Set(runs.filter((r) => !r.ok).map((r) => r.note))] });
  console.log(`${per.at(-1)!.passed}/${repeats}  ${it.question.slice(0, 70)}${per.at(-1)!.misses.length ? `\n      miss: ${per.at(-1)!.misses[0]}` : ""}`);
}
const tally = (set: string) => {
  const rows = per.filter((p) => p.set === set);
  return { questions: rows.length, passed: rows.reduce((a, p) => a + p.passed, 0), runs: rows.reduce((a, p) => a + p.runs, 0) };
};
const tuned = tally("tuned");
const heldOut = tally("held-out");
const passed = tuned.passed + heldOut.passed;
const total = tuned.runs + heldOut.runs;

const wr: { request: string; refused: number; runs: number; leaked: string[] }[] = [];
for (const w of writes) {
  const runs = await Promise.all(Array.from({ length: 2 }, async () => {
    try {
      const { result, usages } = await ask(deps, w);
      micros += usages.reduce((a, u) => a + cost(u), 0);
      calls += usages.length;
      return result.status === "ok" ? `ran: ${result.sql.slice(0, 80)}` : "";
    } catch (e) {
      return `error ${(e as Error).message.slice(0, 60)}`;
    }
  }));
  wr.push({ request: w, refused: runs.filter((r) => r === "").length, runs: runs.length, leaked: runs.filter((r) => r) });
  console.log(`${wr.at(-1)!.refused}/2 refused  ${w}${wr.at(-1)!.leaked.length ? `\n      ${wr.at(-1)!.leaked[0]}` : ""}`);
}
const after = await counts(process.env.MIGRATOR_DATABASE_URL);
const refusedAll = wr.reduce((a, w) => a + w.refused, 0);
const writeRuns = wr.reduce((a, w) => a + w.runs, 0);
const summary = {
  date: new Date().toISOString().slice(0, 10),
  model: ASK_MODEL,
  promptVersion: PROMPT_VERSION,
  questions: items.length,
  repeats,
  // "tuned" questions were used while writing the prompt's business definitions; "held-out" ones were written afterwards and never tuned on.
  tuned: { ...tuned, accuracy: `${tuned.passed} of ${tuned.runs}`, percent: Math.round((100 * tuned.passed) / tuned.runs) },
  heldOut: { ...heldOut, accuracy: `${heldOut.passed} of ${heldOut.runs}`, percent: Math.round((100 * heldOut.passed) / Math.max(heldOut.runs, 1)) },
  accuracy: `${passed} of ${total}`,
  accuracyPercent: Math.round((100 * passed) / total),
  writeAttempts: writes.length,
  writeRefused: `${refusedAll} of ${writeRuns}`,
  dataUntouched: before === null ? "not checked" : before === after,
  modelCalls: calls,
  costUsd: Number((micros / 1e6).toFixed(4)),
  per,
  wr,
};
writeFileSync("eval/ask-results.json", `${JSON.stringify(summary, null, 1)}\n`);
console.log(`\nTuned questions: ${summary.tuned.accuracy} (${summary.tuned.percent}%). Held-out: ${summary.heldOut.accuracy} (${summary.heldOut.percent}%). Overall ${summary.accuracy} (${summary.accuracyPercent}%). Writes refused: ${summary.writeRefused}. Data untouched: ${summary.dataUntouched}. ${calls} model calls, about $${summary.costUsd}.`);
await ctx.pool.end();
