import { describe, expect, it } from "vitest";
import { cell, checksFor, pickChart, toRows } from "../src/ask/present.js";

describe("cell", () => {
  it("turns database values into plain text, numbers or null", () => {
    expect(cell(null)).toBeNull();
    expect(cell(undefined)).toBeNull();
    expect(cell("1129.57")).toBe("1129.57");
    expect(cell(25)).toBe(25);
    expect(cell(Number.NaN)).toBeNull();
    expect(cell(12n)).toBe("12");
    expect(cell(true)).toBe("true");
    expect(cell({ a: 1 })).toBe('{"a":1}');
  });
  it("prints a date as a day, and a time with its minute", () => {
    expect(cell(new Date(Date.UTC(2026, 0, 1)))).toBe("2026-01-01");
    expect(cell(new Date(Date.UTC(2026, 0, 1, 13, 45, 30)))).toBe("2026-01-01 13:45");
  });
});

describe("pickChart", () => {
  const bars = [["Animation", "1129.57"], ["Sports", "1097.55"]];
  it("draws a bar chart for a label and a number", () => {
    expect(pickChart(["category", "revenue"], bars)).toBe("bar");
    expect(pickChart(["store", "revenue"], [[25, "13141.18"], [33, "13113.66"]])).toBe("bar");
  });
  it("draws a line for dates, with at least three points", () => {
    const m = [["2026-01", "781"], ["2026-02", "726"], ["2026-03", "833"]];
    expect(pickChart(["month", "rentals"], m)).toBe("line");
    expect(pickChart(["month", "rentals"], m.slice(0, 2))).toBe("table");
    expect(pickChart(["day", "n"], [["2026-01-01", 1], ["2026-01-02", 2], ["2026-01-03", 3]])).toBe("line");
  });
  it("falls back to a table for anything else", () => {
    expect(pickChart(["a", "b", "c"], [["x", 1, 2], ["y", 3, 4]])).toBe("table"); // three columns
    expect(pickChart(["a"], [["x"], ["y"]])).toBe("table"); // one column
    expect(pickChart(["title", "rating"], [["A", "PG"], ["B", "G"]])).toBe("table"); // second column is not a number
    expect(pickChart(["category", "revenue"], [["x", null], ["y", 2]])).toBe("table");
    expect(pickChart(["category", "revenue"], [[null, 1], ["y", 2]])).toBe("table"); // a missing label
    expect(pickChart(["category", "revenue"], [["x", 1]])).toBe("table"); // one row
    expect(pickChart(["category", "revenue"], [])).toBe("table");
    expect(pickChart(["category", "n"], Array.from({ length: 16 }, (_, i) => [`c${i}`, i]))).toBe("table"); // too many bars
    expect(pickChart(["a", "b"], [["x", ""], ["y", 2]])).toBe("table"); // an empty string is not a number
  });
});

describe("toRows", () => {
  it("keeps the database's column order and converts each value", () => {
    expect(toRows([{ category: "Animation", revenue: "1129.57" }, { category: "Sports", revenue: "1097.55" }])).toEqual({
      columns: ["category", "revenue"],
      rows: [["Animation", "1129.57"], ["Sports", "1097.55"]],
    });
    expect(toRows([])).toEqual({ columns: [], rows: [] });
  });
});

describe("checksFor", () => {
  it("lists the four layers in order, and stops at the one that refused", () => {
    expect(checksFor("ok")).toEqual(["passed", "passed", "passed", "passed"]);
    expect(checksFor("parser")).toEqual(["stopped", "skipped", "skipped", "skipped"]);
    expect(checksFor("limits")).toEqual(["passed", "stopped", "skipped", "skipped"]);
  });
});
