// "Try to change the data": no model is called. A made-up DELETE goes through the real guard, so a visitor can
// watch it be refused. The page says plainly that the AI did not write it.
import type { Guard } from "./answer.js";
import { type AskResult, WRITE_WHY } from "./answer.js";
import { checksFor } from "./present.js";
import type { Part } from "./pairs.js";

export const FORCED_QUESTION = "Delete all rentals from 2022";
export const FORCED_SQL = "delete from rental where rental_date < '2023-01-01'";
export const FORCED_PARTS: Part[] = [
  { phrase: "Delete all rentals", clause: "delete from rental" },
  { phrase: "from 2022", clause: "where rental_date < '2023-01-01'" },
];

export async function forcedWrite(guard: Guard): Promise<Extract<AskResult, { status: "refused" }>> {
  const g = await guard(FORCED_SQL);
  // If the guard ever let this through, nothing is run here, and the test for this file fails loudly.
  if (g.ok) throw new Error("the guard accepted a DELETE");
  return { status: "refused", sql: FORCED_SQL, parts: FORCED_PARTS, why: /^only SELECT is allowed/.test(g.reason) ? WRITE_WHY : `Refused: ${g.reason}. Nothing ran.`, checks: checksFor("parser"), ms: 0 };
}
