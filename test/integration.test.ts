/** Each tool against Pagila in Docker (pnpm db:up && pnpm db:seed). */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bootstrap } from "../src/bootstrap.js";
import type { Ctx } from "../src/context.js";
import { describeTable } from "../src/tools/describe-table.js";
import { explainQuery } from "../src/tools/explain-query.js";
import { listTables } from "../src/tools/list-tables.js";
import { runQuery } from "../src/tools/run-query.js";
import { schemaOverview } from "../src/resources/schema-overview.js";
import { DEMO_QUERIES } from "./fixtures/demo-queries.js";

let ctx: Ctx;
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);

beforeAll(async () => {
  process.env.DATABASE_URL ??= "postgresql://demo_readonly:local-readonly@localhost:5433/neondb";
  process.env.QUERY_TIMEOUT_MS = "2000";
  ctx = await bootstrap();
});
afterAll(async () => ctx?.pool.end());

describe("tools on Pagila", () => {
  it("list_tables lists tables and views, without the payment partitions", () => {
    const tables = body(listTables(ctx)).map((t: { table: string }) => t.table);
    expect(tables).toContain("pagila.film");
    expect(tables).toContain("pagila.sales_by_film_category");
    expect(tables.some((t: string) => t.includes("payment_p20"))).toBe(false);
  });

  it("describe_table returns columns, keys and at most 5 sample rows", async () => {
    const d = body(await describeTable(ctx, "film"));
    expect(d.columns.map((c: { column: string }) => c.column)).toContain("title");
    expect(d.keys[0]).toMatchObject({ kind: "primary key", columns: ["film_id"] });
    expect(d.sample_rows.length).toBe(5);
  });

  it("describe_table refuses names outside the allowlist", async () => {
    const r = await describeTable(ctx, "pg_roles");
    expect(r).toMatchObject({ isError: true });
  });

  it.each(DEMO_QUERIES.map((q) => [q.question, q]))("demo question gives the expected result: %s", async (_q, q) => {
    const r = body(await runQuery(ctx, q.sql));
    expect(r.row_count).toBe(q.rows);
    expect(r.rows[0]).toMatchObject(q.first);
  });

  it("caps rows at MAX_ROWS and says so", async () => {
    const r = body(await runQuery(ctx, "select * from rental"));
    expect(r.row_count).toBe(200);
    expect(r.truncated).toBe(true);
  });

  it("refuses a result with two columns of the same name instead of losing a value", async () => {
    const r = await runQuery(ctx, "select * from film f join inventory i on i.film_id = f.film_id limit 1");
    expect(r).toMatchObject({ isError: true });
    expect(r.content[0].text).toMatch(/more than one column named/);
  });

  it("returns the SQL that ran", async () => {
    const r = body(await runQuery(ctx, "select title from film limit 1"));
    expect(r.sql).toMatch(/SELECT\s+title\s+FROM film/);
  });

  it("stops a slow query at the timeout with a clean error", async () => {
    const r = await runQuery(ctx, "select count(*) from rental a, rental b, rental c");
    expect(r).toMatchObject({ isError: true });
    expect(r.content[0].text).toContain("time limit");
  });

  it("refuses a write and makes no change", async () => {
    const r = await runQuery(ctx, "delete from rental");
    expect(r).toMatchObject({ isError: true });
    const n = body(await runQuery(ctx, "select count(*)::int as n from rental"));
    expect(n.rows[0].n).toBeGreaterThan(16000);
  });

  it("explain_query returns a JSON plan without running ANALYZE", async () => {
    const r = body(await explainQuery(ctx, "select * from film where film_id = 1"));
    expect(JSON.stringify(r.plan)).toContain("Node Type");
    expect(JSON.stringify(r.plan)).not.toContain("Actual Rows");
  });

  it("schema://overview lists every table and view", () => {
    const text = schemaOverview(ctx).contents[0].text;
    for (const t of ctx.catalog.listed) expect(text).toContain(`## ${t.schema}.${t.name}`);
  });
});
