/**
 * Layer 2 of 4: limits. Every query runs inside a read-only transaction with a
 * statement timeout, wrapped so at most MAX_ROWS + 1 rows come back, and the
 * transaction is always rolled back.
 */
import pg from "pg";
import type { Config } from "./config.js";

export const MAX_PAYLOAD_BYTES = 1_000_000;
export const MAX_CELL_CHARS = 2_000;

export type QueryResult = {
  rows: Record<string, unknown>[];
  rowCount: number;
  truncated: boolean;
  sql: string;
};

export class QueryTimeout extends Error {
  constructor() {
    super("The query took longer than the time limit and was stopped.");
  }
}

/** Rows come back as objects, so two columns with one name would silently lose a value. Refuse instead. */
export class DuplicateColumns extends Error {
  constructor(public names: string[]) {
    super(
      `The result has more than one column named ${names.map((n) => `"${n}"`).join(", ")}. ` +
        'Give each column a unique alias (for example "f.last_update as film_updated") so no values are lost.',
    );
  }
}

export function createPool(cfg: Config): pg.Pool {
  return new pg.Pool({
    connectionString: cfg.databaseUrl,
    // Neon caps demo_readonly at 10 connections. Cloud Run or Docker: 5. Vercel, where instances are not capped: 2.
    max: cfg.poolMax,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
  });
}

/** Runs SQL in a read-only transaction with a timeout, and always rolls back. */
async function readOnlyResult<T extends pg.QueryResultRow>(
  pool: pg.Pool,
  timeoutMs: number,
  text: string,
  values: unknown[] = [],
): Promise<pg.QueryResult<T>> {
  const client = await pool.connect();
  try {
    await client.query("begin transaction read only");
    await client.query(`set local statement_timeout = ${Math.floor(timeoutMs)}`);
    return await client.query<T>(text, values);
  } finally {
    await client.query("rollback").catch(() => undefined);
    client.release();
  }
}

/** Runs fixed SQL written by this server (catalog lookups), read only. Never user SQL. */
export async function readOnly<T extends pg.QueryResultRow>(
  pool: pg.Pool,
  timeoutMs: number,
  text: string,
  values: unknown[] = [],
): Promise<T[]> {
  return (await readOnlyResult<T>(pool, timeoutMs, text, values)).rows;
}

function cutCell(v: unknown): unknown {
  if (typeof v === "string" && v.length > MAX_CELL_CHARS) return `${v.slice(0, MAX_CELL_CHARS)}… [cut at ${MAX_CELL_CHARS} characters]`;
  return v;
}

/** Runs SQL that has already passed guardSql. `normalised` is the deparsed text. */
export async function runGuarded(pool: pg.Pool, cfg: Config, normalised: string, prefix = ""): Promise<QueryResult> {
  const limit = cfg.maxRows + 1;
  const text = prefix ? `${prefix} ${normalised}` : `select * from (${normalised}) as q limit ${limit}`;
  let res: pg.QueryResult<Record<string, unknown>>;
  try {
    res = await readOnlyResult(pool, cfg.queryTimeoutMs, text);
  } catch (e) {
    if ((e as { code?: string }).code === "57014") throw new QueryTimeout();
    // Postgres refuses `select * from (... two columns named x ...) as q` with 42702.
    const m = /column reference "(.+)" is ambiguous/.exec((e as Error).message);
    if ((e as { code?: string }).code === "42702" && m) throw new DuplicateColumns([m[1]]);
    throw e;
  }

  const seen = new Set<string>();
  const dups = new Set<string>();
  for (const f of res.fields) (seen.has(f.name) ? dups : seen).add(f.name);
  if (dups.size > 0) throw new DuplicateColumns([...dups]);

  let rows = res.rows;
  let truncated = false;
  if (!prefix && rows.length > cfg.maxRows) {
    rows = rows.slice(0, cfg.maxRows);
    truncated = true;
  }
  rows = rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, cutCell(v)])));

  // Payload cap: drop rows from the end until the JSON fits.
  while (rows.length > 0 && Buffer.byteLength(JSON.stringify(rows)) > MAX_PAYLOAD_BYTES) {
    rows = rows.slice(0, Math.floor(rows.length * 0.8));
    truncated = true;
  }
  return { rows, rowCount: rows.length, truncated, sql: normalised };
}
