import type pg from "pg";
import type { Catalog } from "./catalog.js";
import type { Config } from "./config.js";
import type { GuardResult } from "./sql-guard.js";

/** What every tool needs. `caller` is the hashed caller id on the hosted endpoint (never a raw IP). */
export type Ctx = {
  cfg: Config;
  pool: pg.Pool;
  catalog: Catalog;
  guardSql: (sql: string) => Promise<GuardResult>;
  caller?: string;
};

export function text(value: unknown) {
  return { content: [{ type: "text" as const, text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }] };
}

export function toolError(message: string) {
  return { ...text(message), isError: true };
}
