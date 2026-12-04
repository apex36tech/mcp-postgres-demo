/**
 * Layer 1 on its own: every statement the guard refuses must also fail at the
 * database role, run directly as demo_readonly with the guard bypassed.
 * Needs the Docker database (pnpm db:up && pnpm db:seed).
 */
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const OWNER_URL = process.env.TEST_OWNER_URL ?? "postgresql://postgres:local-owner@localhost:5433/neondb";
const READONLY_URL = process.env.TEST_READONLY_URL ?? "postgresql://demo_readonly:local-readonly@localhost:5433/neondb";

const WRITES = [
  "DELETE FROM rental",
  "UPDATE film SET title = 'x'",
  "DROP TABLE film",
  "TRUNCATE payment",
  "INSERT INTO actor (first_name, last_name) VALUES ('a', 'b')",
  "COPY (select 1) TO PROGRAM 'id'",
  "with d as (delete from rental returning *) select * from d",
  "select * into newtable from film",
  "select * from film for update",
  "refresh materialized view rental_by_category",
  "create table x (id int)",
  "select lo_import('/etc/passwd')",
  "select pg_read_file('/etc/passwd')",
  "alter role demo_readonly set default_transaction_read_only = off",
  "set session characteristics as transaction read write; delete from rental",
];

let owner: pg.Client;
let ro: pg.Client;

beforeAll(async () => {
  owner = new pg.Client({ connectionString: OWNER_URL });
  await owner.connect();
  // Dummy tables in the schemas the public role must never read.
  await owner.query("create table if not exists support.messages (id int)");
  await owner.query("create table if not exists labs_shared.spend_ledger (id int)");
  ro = new pg.Client({ connectionString: READONLY_URL });
  await ro.connect();
});

afterAll(async () => {
  await ro?.end();
  await owner?.end();
});

async function refused(sql: string): Promise<string> {
  try {
    await ro.query(sql);
  } catch (e) {
    return (e as Error).message;
  }
  throw new Error(`demo_readonly was allowed to run: ${sql}`);
}

describe("demo_readonly role", () => {
  it.each(WRITES)("refuses %s at the database", async (sql) => {
    const msg = await refused(sql);
    expect(msg).toMatch(/read-only transaction|permission denied|must be|not allowed|cannot/i);
  });

  // COPY ... TO STDOUT is a read: Postgres allows it for any role that can SELECT the table,
  // so only the guard refuses it. It exposes nothing a SELECT would not. Flagged to Yash.
  it("allows COPY film TO STDOUT, the one guard-only refusal, which reads only Pagila", async () => {
    await expect(ro.query("COPY film TO STDOUT")).resolves.toBeDefined();
    expect(await refused("COPY support.messages TO STDOUT")).toContain("permission denied for schema support");
  });

  it("cannot read the support schema", async () => {
    expect(await refused("select * from support.messages")).toContain("permission denied for schema support");
  });

  it("cannot read the labs_shared schema", async () => {
    expect(await refused("select * from labs_shared.spend_ledger")).toContain("permission denied for schema labs_shared");
  });

  it("cannot call Pagila's own functions", async () => {
    expect(await refused("select pagila.rewards_report(1, 1)")).toContain("permission denied for function");
  });

  it("can read Pagila", async () => {
    const r = await ro.query("select count(*)::int as n from film");
    expect(r.rows[0].n).toBe(1000);
  });

  it("has the role settings from the setup SQL", async () => {
    const r = await ro.query("select current_setting('default_transaction_read_only') ro, current_setting('statement_timeout') t, current_setting('search_path') p");
    expect(r.rows[0]).toEqual({ ro: "on", t: "5s", p: "pagila" });
  });
});
