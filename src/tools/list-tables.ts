import type { Ctx } from "../context.js";
import { text } from "../context.js";

export function listTables(ctx: Ctx) {
  return text(
    ctx.catalog.listed.map((t) => ({ table: `${t.schema}.${t.name}`, kind: t.kind, approx_rows: t.approxRows, description: t.note })),
  );
}
