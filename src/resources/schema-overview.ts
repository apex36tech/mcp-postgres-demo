import type { Ctx } from "../context.js";

export const SCHEMA_OVERVIEW_URI = "schema://overview";

/** Built once at start-up from the catalog and cached in memory. */
export function schemaOverview(ctx: Ctx) {
  return { contents: [{ uri: SCHEMA_OVERVIEW_URI, mimeType: "text/markdown", text: ctx.catalog.overview }] };
}
