/**
 * Layer 1 of 4: a parser-based check that only lets one plain SELECT through.
 *
 * Postgres's own parser (libpg-query, compiled to WebAssembly) builds the tree.
 * We walk every node of it, reject anything that could write, lock, sleep, read
 * files or reach outside the allowed schema, then deparse the checked tree back
 * to SQL. What runs is exactly what was checked. No regex is the main check.
 *
 * The database role (layer 3) refuses the same things on its own, so a bug here
 * still cannot change data. See test/db-role.test.ts.
 */
import { parse } from "libpg-query";
import { deparse } from "pgsql-deparser";

export type GuardResult = { ok: true; normalised: string } | { ok: false; reason: string };

export type GuardContext = {
  /** Schemas a query may name, for example ["pagila"]. */
  allowedSchemas: string[];
  /** Tables and views in the allowed schemas, read once at start-up. Unqualified names must be one of these. */
  relations: Set<string>;
  /** Functions defined in the allowed schemas (Pagila's own). Calling any of them is refused. */
  schemaFunctions: Set<string>;
  maxSqlChars: number;
};

/** Functions that are refused by name, with or without a schema prefix. A trailing * matches a prefix. */
export const DENIED_FUNCTIONS: readonly string[] = [
  "pg_sleep*",
  "set_config",
  "current_setting",
  "pg_terminate_backend",
  "pg_cancel_backend",
  "pg_read_file",
  "pg_read_binary_file",
  "pg_ls_*",
  "lo_*",
  "dblink*",
  "query_to_xml*",
  "table_to_xml*",
  "schema_to_xml*",
  "database_to_xml*",
  "cursor_to_xml*",
  "ts_stat",
  "ts_rewrite", // its (tsquery, text) form runs the SELECT passed as text
  "pg_stat_*", // pg_stat_get_activity and friends would show other visitors' SQL (every visitor shares one role)
  "pg_show_all_settings",
  "pg_get_backend_memory_contexts",
  "pg_blocking_pids",
  "pg_listening_channels",
  "pg_advisory*",
  "pg_try_advisory*",
  "pg_notify",
  "pg_reload_conf",
  "pg_logical_emit_message",
  "nextval",
  "setval",
];

/** Statement-level nodes that write or change state. Found anywhere in the tree, they are refused. */
const WRITE_NODES = new Set(["InsertStmt", "UpdateStmt", "DeleteStmt", "MergeStmt"]);

class Refused extends Error {}

function isDeniedFunction(name: string): boolean {
  return DENIED_FUNCTIONS.some((p) => (p.endsWith("*") ? name.startsWith(p.slice(0, -1)) : name === p));
}

function names(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  return list.map((n) => (n as { String?: { sval?: string } })?.String?.sval ?? "");
}

type Node = Record<string, unknown>;

function cteNames(withClause: unknown): string[] {
  const ctes = (withClause as { ctes?: unknown[] } | undefined)?.ctes ?? [];
  return ctes.map((c) => ((c as Node).CommonTableExpr as { ctename: string }).ctename);
}

export function createGuard(ctx: GuardContext) {
  const allowed = new Set(ctx.allowedSchemas.map((s) => s.toLowerCase()));

  function checkRangeVar(rv: { schemaname?: string; relname: string; catalogname?: string }, scope: Set<string>) {
    if (rv.catalogname) throw new Refused("cross-database names are not allowed");
    if (rv.schemaname) {
      if (!allowed.has(rv.schemaname)) throw new Refused(`schema "${rv.schemaname}" is not allowed`);
      if (!ctx.relations.has(rv.relname)) throw new Refused(`unknown table "${rv.schemaname}.${rv.relname}"`);
      return;
    }
    if (scope.has(rv.relname)) return; // a CTE name in scope
    if (!ctx.relations.has(rv.relname)) {
      throw new Refused(`table "${rv.relname}" is not in the allowed schemas`);
    }
  }

  function checkFuncCall(fc: { funcname?: unknown }) {
    const parts = names(fc.funcname);
    const name = parts[parts.length - 1] ?? "";
    const schema = parts.length > 1 ? parts[parts.length - 2] : undefined;
    if (isDeniedFunction(name)) throw new Refused(`function "${name}" is not allowed`);
    if (schema && schema !== "pg_catalog" && !allowed.has(schema)) {
      throw new Refused(`functions in schema "${schema}" are not allowed`);
    }
    if ((!schema || allowed.has(schema)) && ctx.schemaFunctions.has(name)) {
      throw new Refused(`function "${name}" belongs to the sample database and is not allowed`);
    }
  }

  /** Walks any node. `scope` holds the CTE names visible at this point. */
  function walk(node: unknown, scope: Set<string>): void {
    if (Array.isArray(node)) {
      for (const n of node) walk(n, scope);
      return;
    }
    if (!node || typeof node !== "object") return;
    const obj = node as Node;

    for (const [key, value] of Object.entries(obj)) {
      if (WRITE_NODES.has(key)) throw new Refused("only SELECT is allowed (found a data-changing statement)");
      if (key === "SelectStmt") {
        walkSelect(value as Node, scope);
        continue;
      }
      if (key === "RangeVar") {
        checkRangeVar(value as { schemaname?: string; relname: string }, scope);
        continue;
      }
      if (key === "FuncCall") checkFuncCall(value as { funcname?: unknown });
      walk(value, scope);
    }
  }

  /** A SELECT body. Set-operation arms (larg, rarg) arrive without the SelectStmt wrapper. */
  function walkSelect(sel: Node, outer: Set<string>): void {
    if (sel.intoClause) throw new Refused("SELECT INTO is not allowed");
    if (Array.isArray(sel.lockingClause) && sel.lockingClause.length > 0) {
      throw new Refused("locking clauses (FOR UPDATE, FOR SHARE) are not allowed");
    }

    let scope = outer;
    const withClause = sel.withClause as { ctes?: unknown[]; recursive?: boolean } | undefined;
    if (withClause?.ctes) {
      const all = cteNames(withClause);
      // A non-recursive CTE sees only the CTEs before it; a recursive WITH sees them all.
      withClause.ctes.forEach((cte, i) => {
        const visible = new Set([...outer, ...(withClause.recursive ? all : all.slice(0, i))]);
        walk((cte as Node).CommonTableExpr, visible);
      });
      scope = new Set([...outer, ...all]);
    }

    for (const [key, value] of Object.entries(sel)) {
      if (key === "withClause") continue;
      if (key === "larg" || key === "rarg") {
        walkSelect(value as Node, scope);
        continue;
      }
      walk(value, scope);
    }
  }

  async function guardSql(sql: string): Promise<GuardResult> {
    if (typeof sql !== "string" || sql.trim() === "") return { ok: false, reason: "empty query" };
    if (sql.length > ctx.maxSqlChars) return { ok: false, reason: `query is longer than ${ctx.maxSqlChars} characters` };
    if (sql.includes("\u0000")) return { ok: false, reason: "query contains a NUL byte" };

    let tree;
    try {
      tree = await parse(sql);
    } catch {
      return { ok: false, reason: "the query could not be parsed" };
    }
    const stmts = tree.stmts ?? [];
    if (stmts.length !== 1) return { ok: false, reason: "exactly one statement is allowed" };
    const stmt = stmts[0].stmt as Node | undefined;
    if (!stmt || !("SelectStmt" in stmt)) {
      const kind = stmt ? Object.keys(stmt)[0] : "empty";
      return { ok: false, reason: `only SELECT is allowed (got ${kind})` };
    }

    try {
      walk(stmt, new Set());
    } catch (e) {
      if (e instanceof Refused) return { ok: false, reason: e.message };
      throw e;
    }

    const normalised = await deparse(stmt as never);
    return { ok: true, normalised };
  }

  return { guardSql };
}
