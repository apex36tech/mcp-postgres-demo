import { MAX_PARTS, MAX_QUESTION_CHARS } from "./prompt.js";

/** Strips control and invisible characters and angle brackets, and collapses spaces. Empty if nothing is left. */
export function cleanQuestion(raw: string): string {
  return raw
    .replace(/[\p{Cc}\p{Cf}]+/gu, " ")
    .replace(/</g, "(")
    .replace(/>/g, ")")
    .replace(/\s+/g, " ")
    .trim();
}
export const tooLong = (q: string) => q.length > MAX_QUESTION_CHARS;

export type Part = { phrase: string; clause: string };

/**
 * Keeps only the pairs the page can honestly draw: the phrase really is in the question, the clause really
 * is in the SQL, and no two pairs overlap. The model's word is not enough; each pair is checked here.
 */
export function validParts(question: string, sql: string, parts: Part[]): Part[] {
  const out: Part[] = [];
  const takenQ: [number, number][] = [];
  const takenS: [number, number][] = [];
  const free = (taken: [number, number][], a: number, b: number) => taken.every(([x, y]) => b <= x || a >= y);
  for (const p of parts.slice(0, MAX_PARTS * 2)) {
    const phrase = p.phrase.trim();
    const clause = p.clause.trim();
    if (phrase.length < 2 || clause.length < 2) continue;
    const qi = question.toLowerCase().indexOf(phrase.toLowerCase());
    const si = sql.indexOf(clause);
    if (qi < 0 || si < 0) continue;
    if (!free(takenQ, qi, qi + phrase.length) || !free(takenS, si, si + clause.length)) continue;
    takenQ.push([qi, qi + phrase.length]);
    takenS.push([si, si + clause.length]);
    // The page needs the words as they appear in the question, so a different capital letter cannot break the match.
    out.push({ phrase: question.slice(qi, qi + phrase.length), clause });
    if (out.length === MAX_PARTS) break;
  }
  return out;
}

/** A model-written title is shown as plain text: short, one line, no dashes. */
export function safeTitle(title: string): string {
  const t = title.replace(/[\p{Cc}\p{Cf}]+/gu, " ").replace(/[–—]/g, ",").replace(/\s+/g, " ").trim();
  return t.length > 90 ? `${t.slice(0, 87).trimEnd()}...` : t;
}
