/** Shared start-up for every entry point: config, pool, catalog and guard. */
import { existsSync, readFileSync } from "node:fs";
import { loadModule } from "libpg-query";
import { loadCatalog } from "./catalog.js";
import { loadConfig } from "./config.js";
import type { Ctx } from "./context.js";
import { createPool } from "./db.js";
import { createGuard } from "./sql-guard.js";

// The SQL parser is WebAssembly. The build copies its .wasm next to the compiled code, and this
// explicit URL is what makes bundlers (Vercel) include the file. Under tests (src/), the package
// finds its own copy, so loading is skipped there.
const BUNDLED_WASM = new URL("./libpg-query.wasm", import.meta.url);

export async function bootstrap(): Promise<Ctx> {
  if (existsSync(BUNDLED_WASM)) await loadModule({ wasm: readFileSync(BUNDLED_WASM) });
  const cfg = loadConfig();
  const pool = createPool(cfg);
  const catalog = await loadCatalog(pool, cfg);
  const { guardSql } = createGuard({
    allowedSchemas: cfg.allowedSchemas,
    relations: catalog.relations,
    schemaFunctions: catalog.functions,
    maxSqlChars: cfg.maxSqlChars,
  });
  return { cfg, pool, catalog, guardSql };
}
