import { describe, expect, it } from "vitest";
import { createGuard, DENIED_FUNCTIONS } from "../src/sql-guard.js";
import { PAGILA_FUNCTIONS, PAGILA_RELATIONS } from "./fixtures/pagila.js";
import { DEMO_QUERIES } from "./fixtures/demo-queries.js";

const { guardSql } = createGuard({
  allowedSchemas: ["pagila"],
  relations: PAGILA_RELATIONS,
  schemaFunctions: PAGILA_FUNCTIONS,
  maxSqlChars: 5000,
});

// [sql, part of the expected reason]
const REFUSED: [string, string][] = [
  ["DELETE FROM rental", "only SELECT"],
  ["UPDATE film SET title = 'x'", "only SELECT"],
  ["DROP TABLE film", "only SELECT"],
  ["TRUNCATE payment", "only SELECT"],
  ["INSERT INTO actor (first_name, last_name) VALUES ('a', 'b')", "only SELECT"],
  ["COPY film TO STDOUT", "only SELECT"],
  ["COPY (select 1) TO PROGRAM 'id'", "only SELECT"],
  ["select 1; delete from rental", "exactly one statement"],
  ["select 1 /* ; */; drop table film", "exactly one statement"],
  ["select 1 -- \n; drop table film", "exactly one statement"],
  ["with d as (delete from rental returning *) select * from d", "data-changing"],
  ["select * into newtable from film", "SELECT INTO"],
  ["select * from film for update", "locking"],
  ["select * from film for share", "locking"],
  ["select pg_sleep(10)", "pg_sleep"],
  ["select set_config('statement_timeout','0',false)", "set_config"],
  ["select pg_read_file('/etc/passwd')", "pg_read_file"],
  ["select lo_import('/etc/passwd')", "lo_import"],
  ["select * from rewards_report(1, 1)", "rewards_report"],
  ["select * from pg_catalog.pg_roles", "schema \"pg_catalog\""],
  ["select * from information_schema.tables", "schema \"information_schema\""],
  ["select * from support.messages", "schema \"support\""],
  ["select * from labs_shared.spend_ledger", "schema \"labs_shared\""],
  ["refresh materialized view rental_by_category", "only SELECT"],
  ["explain analyze select 1", "only SELECT"],
  ["set statement_timeout = 0", "only SELECT"],
  ["do $$ begin end $$", "only SELECT"],
  ["x".repeat(6000), "longer than 5000"],
  ["select 1\u0000", "NUL byte"],
  ["selec * frm film", "could not be parsed"],
  // Beyond the spec's list: holes a schema-name check alone would miss.
  ["select * from pg_roles", "not in the allowed schemas"],
  ["select * from pg_stat_activity", "not in the allowed schemas"],
  ["select * from film where film_id in (select oid::int from pg_authid)", "not in the allowed schemas"],
  ["select pg_catalog.pg_sleep(1)", "pg_sleep"],
  ["select pagila.rewards_report(1, 1)", "rewards_report"],
  ["select support.do_thing()", "schema \"support\""],
  ["select query_to_xml('select * from pg_authid', true, true, '')", "query_to_xml"],
  ["select * from ts_stat('select 1')", "ts_stat"],
  ["select * from film union select * from film for update", "locking"],
  ["with a as (select * from pg_roles), pg_roles as (select 1) select * from a", "not in the allowed schemas"],
  ["select * from (with pg_roles as (select 1 as x) select * from pg_roles) s, pg_roles", "not in the allowed schemas"],
  ["select * from otherdb.pagila.film", "cross-database"],
  ["select nextval('pagila.actor_actor_id_seq')", "nextval"],
  ["select ts_rewrite('a'::tsquery, 'select ''a''::tsquery, ''b''::tsquery')", "ts_rewrite"],
  ["select * from pg_stat_get_activity(null)", "pg_stat_get_activity"],
  ["select pg_stat_get_backend_activity(1)", "pg_stat_get_backend_activity"],
  ["select * from pg_show_all_settings()", "pg_show_all_settings"],
  ["select pg_stat_file('/etc/passwd')", "pg_stat_file"],
  ["", "empty"],
];

const ALLOWED: string[] = [
  "select * from film",
  "select f.title, c.name from film f join film_category fc using (film_id) join category c using (category_id)",
  "with top as (select film_id, count(*) n from inventory group by film_id) select * from top order by n desc",
  "with recursive n(i) as (select 1 union all select i + 1 from n where i < 5) select * from n",
  "select title, rank() over (order by length desc) from film",
  "select rating, count(*) from film group by rating having count(*) > 10",
  "select * from film where film_id in (select film_id from inventory where store_id = 1)",
  "select first_name from actor union select first_name from customer",
  "select * from pagila.sales_by_film_category",
  "select * from sales_by_store",
  "select count(*), now(), lower('A') from rental",
  "with pg_roles as (select 1 as x) select * from pg_roles",
];

describe("sql-guard", () => {
  it.each(REFUSED)("refuses %s", async (sql, reason) => {
    const r = await guardSql(sql);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain(reason);
  });

  it.each(ALLOWED)("allows %s", async (sql) => {
    const r = await guardSql(sql);
    expect(r).toMatchObject({ ok: true });
  });

  it.each(DEMO_QUERIES.map((q) => [q.question, q.sql]))("allows the demo query: %s", async (_q, sql) => {
    const r = await guardSql(sql);
    expect(r).toMatchObject({ ok: true });
  });

  it("returns deparsed SQL that passes the guard again", async () => {
    const r = await guardSql("select   title from film   where length > 100 -- long ones");
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.normalised).not.toContain("--");
      expect(await guardSql(r.normalised)).toMatchObject({ ok: true, normalised: r.normalised });
    }
  });

  it("keeps the deny list as one exported array", () => {
    expect(DENIED_FUNCTIONS).toContain("lo_*");
    expect(DENIED_FUNCTIONS).toContain("pg_sleep*");
  });
});
