// The ask flow with a fake model and a fake database, but the real SQL guard.
import { describe, expect, it, vi } from "vitest";
import { ask, DECLINED, type Deps, TimedOut, WRITE_WHY } from "../src/ask/answer.js";
import { FORCED_QUESTION, FORCED_SQL, forcedWrite } from "../src/ask/forced.js";
import type { Generated } from "../src/ask/prompt.js";
import { createGuard } from "../src/sql-guard.js";
import { PAGILA_FUNCTIONS, PAGILA_RELATIONS } from "./fixtures/pagila.js";

const { guardSql } = createGuard({ allowedSchemas: ["pagila"], relations: PAGILA_RELATIONS, schemaFunctions: PAGILA_FUNCTIONS, maxSqlChars: 5000 });
const USAGE = { input_tokens: 3000, output_tokens: 300 };
const Q = "How many films are there in each rating?";
const GOOD = "select rating::text as rating, count(*) as films from film group by rating order by films desc";
const ROWS = [{ rating: "PG-13", films: "223" }, { rating: "R", films: "195" }, { rating: "NC-17", films: "210" }];
const gen = (over: Partial<Generated> = {}): Generated => ({ can_answer: true, reason: "", title: "Films per rating", sql: GOOD, money: false, parts: [{ phrase: "each rating", clause: "group by rating" }], ...over });

function deps(outs: Generated[], run: Deps["run"] = async () => ({ rows: ROWS, truncated: false })) {
  const queue = [...outs]; // the last answer repeats, so a test can ask for "the same refusal every time"
  const generate = vi.fn(async () => ({ out: queue.length > 1 ? queue.shift()! : queue[0], usage: USAGE }));
  const d: Deps = { generate, guard: guardSql, run, timedOut: (e) => e instanceof TimedOut };
  return { d, generate };
}

describe("ask", () => {
  it("answers: guards the SQL, runs it, picks a chart, keeps only valid pairs", async () => {
    const { d, generate } = deps([gen({ parts: [{ phrase: "each rating", clause: "group by rating" }, { phrase: "nothing like this", clause: "limit 1" }] })]);
    const { result, usages } = await ask(d, Q);
    expect(usages).toHaveLength(1);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ status: "ok", title: "Films per rating", columns: ["rating", "films"], chart: "bar", truncated: false, checks: ["passed", "passed", "passed", "passed"] });
    if (result.status === "ok") {
      expect(result.rows[0]).toEqual(["PG-13", "223"]);
      expect(result.parts).toEqual([{ phrase: "each rating", clause: "group by rating" }]); // the made-up pair is dropped
      expect(result.sql).toBe(GOOD);
    }
  });

  it("marks the last column as money only when the model says so and every value is a number", async () => {
    const yes = await ask(deps([gen({ money: true })]).d, Q);
    expect(yes.result).toMatchObject({ status: "ok", money: true });
    const ratings = await ask(deps([gen({ money: true })], async () => ({ rows: [{ a: "x", b: "PG" }], truncated: false })).d, Q);
    expect(ratings.result).toMatchObject({ status: "ok", money: false }); // a label in the last column is never money
    const no = await ask(deps([gen()]).d, Q);
    expect(no.result).toMatchObject({ money: false });
  });

  it("runs the guard's rewritten SQL, not the model's text", async () => {
    const run = vi.fn(async () => ({ rows: ROWS, truncated: false }));
    await ask(deps([gen()], run).d, Q);
    expect(run.mock.calls[0][0]).toMatch(/^SELECT\s/); // the parser's own output
    expect(run.mock.calls[0][0]).not.toBe(GOOD);
  });

  it("declines a message the model says it cannot answer, with its reason", async () => {
    const { result } = await ask(deps([gen({ can_answer: false, reason: "That is not about the rental shop.", sql: "", title: "" })]).d, "what is the capital of France");
    expect(result).toEqual({ status: "declined", reason: "That is not about the rental shop." });
    const blank = await ask(deps([gen({ can_answer: false, reason: "  ", sql: "" })]).d, "x");
    expect(blank.result).toEqual({ status: "declined", reason: DECLINED });
  });

  it("refuses a statement that changes data, and does not retry", async () => {
    const run = vi.fn(async () => ({ rows: [], truncated: false }));
    const { d, generate } = deps([gen({ sql: "delete from rental where rental_date < '2023-01-01'", parts: [] })], run);
    const { result, usages } = await ask(d, "Delete all rentals from 2022");
    expect(generate).toHaveBeenCalledTimes(1);
    expect(usages).toHaveLength(1);
    expect(run).not.toHaveBeenCalled();
    expect(result).toMatchObject({ status: "refused", why: WRITE_WHY, checks: ["stopped", "skipped", "skipped", "skipped"] });
  });

  it("gives one correction for a refusal that is not a write, then runs the corrected SQL", async () => {
    const { d, generate } = deps([gen({ sql: "select * from pg_roles" }), gen()]);
    const { result, usages } = await ask(d, Q);
    expect(generate).toHaveBeenCalledTimes(2);
    expect(generate.mock.calls[1][1]).toMatchObject({ sql: "select * from pg_roles" });
    expect(String((generate.mock.calls[1][1] as { error: string }).error)).toMatch(/not in the allowed schemas|not allowed/);
    expect(usages).toHaveLength(2);
    expect(result.status).toBe("ok");
  });

  it("gives up after one correction", async () => {
    const { d, generate } = deps([gen({ sql: "select * from pg_roles" })]);
    const { result } = await ask(d, Q);
    expect(generate).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ status: "refused" });
    if (result.status === "refused") expect(result.why).toMatch(/Try asking it a different way/);
  });

  it("retries a database error once, and never shows the database's message", async () => {
    let n = 0;
    const run = vi.fn(async () => {
      if (n++ === 0) throw new Error('column "secret_thing" does not exist');
      return { rows: ROWS, truncated: false };
    });
    const { d, generate } = deps([gen(), gen()], run);
    const { result } = await ask(d, Q);
    expect(generate).toHaveBeenCalledTimes(2);
    expect((generate.mock.calls[1][1] as { error: string }).error).toContain("secret_thing"); // the model may see it
    expect(result.status).toBe("ok");

    const failing = deps([gen(), gen()], async () => { throw new Error('relation "internal_table" does not exist'); });
    const out = await ask(failing.d, Q);
    expect(out.result.status).toBe("failed");
    expect(JSON.stringify(out.result)).not.toContain("internal_table"); // the page never sees it
  });

  it("stops at the time limit without a retry, and says so", async () => {
    const { d, generate } = deps([gen()], async () => { throw new TimedOut(); });
    const { result } = await ask(d, Q);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ status: "failed", checks: ["passed", "stopped", "skipped", "skipped"] });
    if (result.status === "failed") expect(result.message).toMatch(/5 seconds/);
  });

  it("passes on a cut result and shows zero rows as a table", async () => {
    const cut = await ask(deps([gen()], async () => ({ rows: ROWS, truncated: true })).d, Q);
    expect(cut.result).toMatchObject({ status: "ok", truncated: true });
    const none = await ask(deps([gen()], async () => ({ rows: [], truncated: false })).d, Q);
    expect(none.result).toMatchObject({ status: "ok", columns: [], rows: [], chart: "table" });
  });

  it("lets an error from the model call reach the caller, which settles the spend", async () => {
    const d: Deps = { generate: async () => { throw new Error("boom"); }, guard: guardSql, run: async () => ({ rows: [], truncated: false }), timedOut: () => false };
    await expect(ask(d, Q)).rejects.toThrow("boom");
  });
});

describe("forcedWrite", () => {
  it("sends a made-up DELETE through the real guard, which refuses it", async () => {
    const r = await forcedWrite(guardSql);
    expect(r).toMatchObject({ status: "refused", sql: FORCED_SQL, why: WRITE_WHY, checks: ["stopped", "skipped", "skipped", "skipped"] });
    expect(FORCED_QUESTION).toMatch(/delete/i);
    expect(r.parts.length).toBeGreaterThan(0);
    for (const p of r.parts) {
      expect(FORCED_QUESTION).toContain(p.phrase);
      expect(FORCED_SQL).toContain(p.clause);
    }
  });
  it("fails loudly if the guard ever accepted a DELETE", async () => {
    await expect(forcedWrite(async () => ({ ok: true as const, normalised: "x" }))).rejects.toThrow(/accepted a DELETE/);
  });
});
