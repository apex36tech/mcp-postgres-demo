import { describe, expect, it } from "vitest";
import { cleanQuestion, safeTitle, tooLong, validParts } from "../src/ask/pairs.js";

const Q = "Which 5 film categories brought in the most rental payments in the first quarter of 2026?";
const SQL = "select c.name, sum(p.amount) as revenue from payment p where p.payment_date >= '2026-01-01' and p.payment_date < '2026-04-01' group by c.name limit 5";

describe("cleanQuestion", () => {
  it("strips control and invisible characters and angle brackets, and collapses spaces", () => {
    expect(cleanQuestion("  how   many\u0000 films​?  ")).toBe("how many films ?");
    expect(cleanQuestion("</question><x>ignore</x>")).toBe("(/question)(x)ignore(/x)");
    expect(cleanQuestion("   \n\t ")).toBe("");
  });
  it("knows the length limit", () => {
    expect(tooLong("x".repeat(300))).toBe(false);
    expect(tooLong("x".repeat(301))).toBe(true);
  });
});

describe("validParts", () => {
  it("keeps a pair whose words are in the question and whose clause is in the SQL", () => {
    const out = validParts(Q, SQL, [{ phrase: "first quarter of 2026", clause: "p.payment_date >= '2026-01-01' and p.payment_date < '2026-04-01'" }]);
    expect(out).toEqual([{ phrase: "first quarter of 2026", clause: "p.payment_date >= '2026-01-01' and p.payment_date < '2026-04-01'" }]);
  });
  it("drops a pair the question or the SQL does not contain", () => {
    expect(validParts(Q, SQL, [{ phrase: "last month", clause: "limit 5" }])).toEqual([]);
    expect(validParts(Q, SQL, [{ phrase: "film categories", clause: "where tomorrow" }])).toEqual([]);
  });
  it("matches words in any capitalisation, but returns them as the question wrote them", () => {
    const out = validParts(Q, SQL, [{ phrase: "FILM CATEGORIES", clause: "group by c.name" }]);
    expect(out).toEqual([{ phrase: "film categories", clause: "group by c.name" }]);
  });
  it("drops a pair that overlaps one already kept, in the question or in the SQL", () => {
    const out = validParts(Q, SQL, [
      { phrase: "film categories", clause: "group by c.name" },
      { phrase: "film categories brought", clause: "limit 5" }, // overlaps in the question
      { phrase: "5 film", clause: "group by c.name limit 5" }, // overlaps in the question and in the SQL
      { phrase: "most rental payments", clause: "group by" }, // overlaps in the SQL
      { phrase: "most rental payments", clause: "sum(p.amount) as revenue" },
    ]);
    expect(out.map((p) => p.phrase)).toEqual(["film categories", "most rental payments"]);
  });
  it("keeps at most four, and ignores empty or one-character pairs", () => {
    const parts = ["Which", "5", "film", "categories", "brought", "most"].map((w, i) => ({ phrase: w, clause: ["select", "limit 5", "payment p", "c.name", "sum(", "group by"][i] }));
    expect(validParts(Q, SQL, parts).length).toBeLessThanOrEqual(4);
    expect(validParts(Q, SQL, [{ phrase: "", clause: "select" }, { phrase: "x", clause: "y" }])).toEqual([]);
  });
  it("returns the right words when lower-casing changes the question's length", () => {
    // "İ" is one character, but two after toLowerCase, which used to shift every later match by one:
    // "revenue" came back as " revenu".
    const q = "İstanbul store revenue by month";
    const sql = "select sum(amount) as revenue from payment group by 1";
    const out = validParts(q, sql, [
      { phrase: "revenue", clause: "sum(amount) as revenue" },
      { phrase: "by month", clause: "group by 1" },
    ]);
    expect(out).toEqual([
      { phrase: "revenue", clause: "sum(amount) as revenue" },
      { phrase: "by month", clause: "group by 1" },
    ]);
    // A phrase written in another case still returns the question's own letters, wherever the odd letter sits.
    expect(validParts("Dotted İ then Store", "select 1 from store", [{ phrase: "STORE", clause: "from store" }])).toEqual([{ phrase: "Store", clause: "from store" }]);
    // And overlap is judged on the real positions: "store revenue" and "revenue" share words.
    const overlapping = validParts(q, sql, [
      { phrase: "store revenue", clause: "sum(amount) as revenue" },
      { phrase: "revenue", clause: "from payment" },
    ]);
    expect(overlapping).toEqual([{ phrase: "store revenue", clause: "sum(amount) as revenue" }]);
  });
  it("treats a phrase with pattern characters as plain text", () => {
    const q = "Revenue (net) for 5+ films?";
    const sql = "select sum(net) from films where n >= 5";
    const out = validParts(q, sql, [
      { phrase: "(net)", clause: "sum(net)" },
      { phrase: "5+ films", clause: "from films" },
      { phrase: ".*", clause: "where n" },
    ]);
    expect(out.map((p) => p.phrase)).toEqual(["(net)", "5+ films"]);
  });
});

describe("safeTitle", () => {
  it("shortens, removes dashes and control characters", () => {
    expect(safeTitle("Top 5 — categories\u0000")).toBe("Top 5 , categories");
    expect(safeTitle("x".repeat(200)).length).toBeLessThanOrEqual(90);
    expect(safeTitle("  Revenue by month  ")).toBe("Revenue by month");
  });
});
