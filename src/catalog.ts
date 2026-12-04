/** Fixed catalog SQL, written by this server, never built from user input. */
import type pg from "pg";
import type { Config } from "./config.js";
import { readOnly } from "./db.js";

export type Catalog = {
  /** Every table, view and partition a query may name (for the guard). */
  relations: Set<string>;
  /** Pagila's own functions (refused by the guard). */
  functions: Set<string>;
  /** Tables and views shown to the assistant (partitions hidden). */
  listed: { schema: string; name: string; kind: "table" | "view" | "materialized view"; approxRows: number; note: string }[];
  overview: string;
};

import { TABLE_NOTES as notes } from "./table-notes.js";

export async function loadCatalog(pool: pg.Pool, cfg: Config): Promise<Catalog> {
  const schemas = cfg.allowedSchemas;
  const rels = await readOnly<{ schema: string; name: string; relkind: string; reltuples: number; relispartition: boolean }>(
    pool,
    cfg.queryTimeoutMs,
    `select n.nspname as schema, c.relname as name, c.relkind::text as relkind,
            greatest(c.reltuples, 0)::bigint as reltuples, c.relispartition
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = any($1) and c.relkind in ('r','p','v','m')
      order by c.relkind, c.relname`,
    [schemas],
  );
  const funcs = await readOnly<{ name: string }>(
    pool,
    cfg.queryTimeoutMs,
    `select distinct p.proname as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = any($1)`,
    [schemas],
  );
  const kind = (k: string) => (k === "v" ? "view" : k === "m" ? "materialized view" : "table") as Catalog["listed"][number]["kind"];
  const listed = rels
    .filter((r) => !r.relispartition)
    .map((r) => ({ schema: r.schema, name: r.name, kind: kind(r.relkind), approxRows: Number(r.reltuples), note: notes[r.name] ?? "" }));

  const overview = await buildOverview(pool, cfg, listed);
  return {
    relations: new Set(rels.map((r) => r.name)),
    functions: new Set(funcs.map((f) => f.name)),
    listed,
    overview,
  };
}

export type Column = { column: string; type: string; nullable: boolean };
export type Key = { kind: "primary key" | "foreign key"; columns: string[]; references?: string };

export async function columnsOf(pool: pg.Pool, cfg: Config, schema: string, table: string): Promise<Column[]> {
  return readOnly<Column>(
    pool,
    cfg.queryTimeoutMs,
    `select a.attname as column, format_type(a.atttypid, a.atttypmod) as type, not a.attnotnull as nullable
       from pg_attribute a
       join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = $1 and c.relname = $2 and a.attnum > 0 and not a.attisdropped
      order by a.attnum`,
    [schema, table],
  );
}

export async function keysOf(pool: pg.Pool, cfg: Config, schema: string, table: string): Promise<Key[]> {
  const rows = await readOnly<{ contype: string; columns: string[]; ref: string | null }>(
    pool,
    cfg.queryTimeoutMs,
    `select con.contype::text as contype,
            array(select a.attname from unnest(con.conkey) k join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k order by k)::text[] as columns,
            case when con.contype = 'f' then (select rc.relname from pg_class rc where rc.oid = con.confrelid) || '(' ||
              array_to_string(array(select a.attname from unnest(con.confkey) k join pg_attribute a on a.attrelid = con.confrelid and a.attnum = k), ', ') || ')' end as ref
       from pg_constraint con
       join pg_class c on c.oid = con.conrelid join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = $1 and c.relname = $2 and con.contype in ('p', 'f')
      order by con.contype desc, con.conname`,
    [schema, table],
  );
  return rows.map((r) => ({
    kind: r.contype === "p" ? "primary key" : "foreign key",
    columns: r.columns,
    ...(r.ref ? { references: r.ref } : {}),
  }));
}

async function buildOverview(pool: pg.Pool, cfg: Config, listed: Catalog["listed"]): Promise<string> {
  const out: string[] = [
    "# Database overview",
    "",
    "Demo on sample data: Pagila, a public sample database of a DVD rental shop. Read only.",
    "Rental dates run from 2022-02-14 to 2026-07-28. Use absolute date ranges inside that window.",
    "",
  ];
  for (const t of listed) {
    const cols = await columnsOf(pool, cfg, t.schema, t.name);
    const keys = t.kind === "table" ? await keysOf(pool, cfg, t.schema, t.name) : [];
    out.push(`## ${t.schema}.${t.name} (${t.kind}, about ${t.approxRows} rows)`);
    if (t.note) out.push(t.note);
    out.push("", `Columns: ${cols.map((c) => `${c.column} ${c.type}`).join(", ")}`);
    for (const k of keys) {
      out.push(k.kind === "primary key" ? `Primary key: ${k.columns.join(", ")}` : `Foreign key: ${k.columns.join(", ")} references ${k.references}`);
    }
    out.push("");
  }
  return out.join("\n");
}
