// The monthly spend cap. The arithmetic runs anywhere; the ledger tests need a database with db/ask-setup.sql
// applied (LEDGER_DATABASE_URL, e.g. postgresql://ask_web:local-ask@localhost:5433/neondb) and are skipped without one.
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cost, MAX_ATTEMPTS, MONTHLY_BUDGET_USD, PER_ATTEMPT, reserve, RESERVE, settle } from "../src/ask/budget.js";

const CAP = MONTHLY_BUDGET_USD * 1_000_000;

describe("cost", () => {
  it("prices input and output tokens, rounded up, in micro-dollars", () => {
    expect(cost({ input_tokens: 1_000_000, output_tokens: 0 })).toBe(100_000);
    expect(cost({ input_tokens: 0, output_tokens: 1_000_000 })).toBe(500_000);
    expect(cost({ input_tokens: 3_000, output_tokens: 300 })).toBe(450);
    expect(cost({ input_tokens: 1, output_tokens: 1 })).toBe(1);
  });
  it("counts cache tokens at the dearer cache-write rate", () => {
    expect(cost({ input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 1_000_000 })).toBe(125_000);
    expect(cost({ input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 1_000_000, cache_creation_input_tokens: null })).toBe(125_000);
  });
  it("sets aside the worst case for every attempt a question may make, far below the cap", () => {
    expect(MONTHLY_BUDGET_USD).toBe(5);
    expect(RESERVE).toBe(PER_ATTEMPT * MAX_ATTEMPTS);
    expect(RESERVE).toBeGreaterThan(cost({ input_tokens: 3_300, output_tokens: 400 }) * MAX_ATTEMPTS); // a normal question fits with room
    expect(CAP / RESERVE).toBeGreaterThan(1000); // at least a thousand worst-case questions a month
  });
});

const url = process.env.LEDGER_DATABASE_URL;
describe.skipIf(!url)("the ledger", () => {
  let db: pg.Pool;
  beforeAll(() => {
    db = new pg.Pool({ connectionString: url, max: 5 });
  });
  afterAll(async () => db?.end());
  const month = "date_trunc('month', now() at time zone 'utc')::date";
  /** The ledger login is read only by default, so a test writes the way the real code does. */
  const write = async (sql: string, values: unknown[] = []) => {
    const c = await db.connect();
    try {
      await c.query("begin read write");
      await c.query(sql, values);
      await c.query("commit");
    } finally {
      c.release();
    }
  };
  const set = (micros: number) =>
    write(`insert into ask.spend (month, usd_micros, calls) values (${month}, $1, 0) on conflict (month) do update set usd_micros = $1, calls = 0`, [micros]);
  const total = async () => Number((await db.query(`select usd_micros from ask.spend where month = ${month}`)).rows[0].usd_micros);
  beforeEach(() => set(0));
  afterAll(async () => {
    if (db) await set(0);
  });

  it("sets the worst case aside, then replaces it with the real cost", async () => {
    expect(await reserve(db)).toBe(true);
    expect(await total()).toBe(RESERVE);
    await settle(db, 520);
    expect(await total()).toBe(520);
  });

  it("gives everything back when no model call was made", async () => {
    await reserve(db);
    await settle(db, 0);
    expect(await total()).toBe(0);
  });

  it("refuses once the month is used up, and counts nothing for the refused question", async () => {
    await set(CAP - RESERVE + 1);
    expect(await reserve(db)).toBe(false);
    expect(await total()).toBe(CAP - RESERVE + 1);
    await set(CAP - RESERVE);
    expect(await reserve(db)).toBe(true); // exactly to the cap is allowed
    expect(await reserve(db)).toBe(false);
  });

  it("lets only as many questions through as fit, even when they arrive together", async () => {
    await set(CAP - 3 * RESERVE);
    const results = await Promise.all(Array.from({ length: 12 }, () => reserve(db)));
    expect(results.filter(Boolean)).toHaveLength(3);
    expect(await total()).toBe(CAP);
  });

  it("never goes below zero when a correction is larger than what was set aside", async () => {
    await settle(db, 0);
    expect(await total()).toBe(0);
  });

  it("uses a login that can touch the ledger and nothing else", async () => {
    const r = await db.query("select has_schema_privilege('pagila', 'usage') as pagila, has_schema_privilege('public', 'usage') as pub");
    expect(r.rows[0]).toEqual({ pagila: false, pub: false });
    const client = await db.connect();
    try {
      await expect(client.query("update ask.spend set calls = calls")).rejects.toThrow(/read-only/); // writes need an explicit read write transaction
    } finally {
      client.release();
    }
  });
});
