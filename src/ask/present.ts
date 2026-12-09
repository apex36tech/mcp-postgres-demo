// Turns database rows into what the page draws. Plain code, no model.
export type Cell = string | number | null;
export type ChartKind = "bar" | "line" | "table";
export type Check = "passed" | "stopped" | "skipped";

/** The server should run in UTC (Vercel does). A date column then comes out as the same day everywhere. */
export function cell(v: unknown): Cell {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) {
    const iso = v.toISOString();
    return iso.endsWith("T00:00:00.000Z") ? iso.slice(0, 10) : iso.slice(0, 16).replace("T", " ");
  }
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "bigint") return v.toString();
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "string") return v;
  return JSON.stringify(v);
}

export const isNumber = (c: Cell) => c !== null && c !== "" && Number.isFinite(Number(c));
const num = isNumber;
const DATE = /^\d{4}-\d{2}(-\d{2})?([ T].*)?$/;

/** One label column and one number column draw a bar chart; a date and a number draw a line; anything else is a table. */
export function pickChart(columns: string[], rows: Cell[][]): ChartKind {
  if (columns.length !== 2 || rows.length < 2) return "table";
  if (!rows.every((r) => num(r[1]))) return "table";
  if (rows.every((r) => typeof r[0] === "string" && DATE.test(r[0]))) return rows.length >= 3 && rows.length <= 60 ? "line" : "table";
  if (rows.some((r) => r[0] === null)) return "table";
  return rows.length <= 15 ? "bar" : "table";
}

export const toRows = (rows: Record<string, unknown>[]): { columns: string[]; rows: Cell[][] } => {
  const columns = rows.length ? Object.keys(rows[0]) : [];
  return { columns, rows: rows.map((r) => columns.map((c) => cell(r[c]))) };
};

/** The four safety layers, in the order the page lists them: parser, limits, row cap, read-only login. */
export function checksFor(stage: "ok" | "parser" | "limits"): Check[] {
  if (stage === "ok") return ["passed", "passed", "passed", "passed"];
  if (stage === "parser") return ["stopped", "skipped", "skipped", "skipped"];
  return ["passed", "stopped", "skipped", "skipped"];
}
