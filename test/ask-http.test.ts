// The hosted function's door: nobody without the shared secret gets as far as the database or the model.
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "../src/ask/vercel.js";

const SECRET = "s".repeat(40);
const call = (authorization?: string, body: string = JSON.stringify({ question: "How many films?" })) =>
  POST(new Request("http://ask.test/api/ask", { method: "POST", body, headers: authorization ? { authorization } : {} }));

afterEach(() => vi.unstubAllEnvs());

describe("POST /api/ask", () => {
  it("refuses everyone while the secret is unset or short", async () => {
    vi.stubEnv("ASK_SHARED_SECRET", "");
    expect((await call("Bearer ")).status).toBe(401);
    vi.stubEnv("ASK_SHARED_SECRET", "short");
    expect((await call("Bearer short")).status).toBe(401);
  });
  it("refuses a missing or wrong secret", async () => {
    vi.stubEnv("ASK_SHARED_SECRET", SECRET);
    expect((await call()).status).toBe(401);
    expect((await call(`Bearer ${SECRET}x`)).status).toBe(401);
    expect((await call(SECRET)).status).toBe(401);
  });
  it("accepts the right secret, then checks the request before touching anything", async () => {
    vi.stubEnv("ASK_SHARED_SECRET", SECRET);
    const ok = `Bearer ${SECRET}`;
    expect((await call(ok, "{nope")).status).toBe(400);
    expect((await call(ok, "{}")).status).toBe(400);
    expect((await call(ok, JSON.stringify({ question: "   " }))).status).toBe(400);
    expect((await call(ok, JSON.stringify({ question: "x".repeat(301) }))).status).toBe(413);
    expect((await call(ok, "x".repeat(5000))).status).toBe(413);
    expect((await call(ok, JSON.stringify({ scenario: "rm -rf" }))).status).toBe(400);
    expect((await call(ok, JSON.stringify({ question: 12 }))).status).toBe(400);
  });
  it("answers 502, not an internal message, when it cannot start", async () => {
    vi.stubEnv("ASK_SHARED_SECRET", SECRET);
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("LEDGER_DATABASE_URL", "");
    const res = await call(`Bearer ${SECRET}`);
    expect(res.status).toBe(502);
    expect(JSON.stringify(await res.json())).not.toMatch(/LEDGER|DATABASE_URL/);
  });
});
