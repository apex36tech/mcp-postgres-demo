import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "../src/context.js";
import { clientIp, hashIp, LIMIT_MESSAGE, RateLimiter } from "../src/ratelimit.js";
import { createHttpServer } from "../src/transports/http.js";

describe("RateLimiter", () => {
  it("refuses the 31st request in a minute and allows it again in the next minute", () => {
    let now = Date.UTC(2026, 11, 4, 10, 0, 5);
    const rl = new RateLimiter(30, 5000, () => now);
    for (let i = 0; i < 30; i++) expect(rl.take("a")).toBe(true);
    expect(rl.take("a")).toBe(false);
    expect(rl.take("b")).toBe(true); // other callers are not affected
    now += 60_000;
    expect(rl.take("a")).toBe(true);
  });

  it("stops every caller past the daily total", () => {
    const rl = new RateLimiter(30, 3, () => Date.UTC(2026, 11, 4));
    expect([rl.take("a"), rl.take("b"), rl.take("c"), rl.take("d")]).toEqual([true, true, true, false]);
  });

  it("hashes IPs with a daily salt and takes the right-most forwarded address", () => {
    expect(clientIp("1.1.1.1, 2.2.2.2", undefined)).toBe("2.2.2.2");
    expect(clientIp(undefined, "3.3.3.3")).toBe("3.3.3.3");
    expect(clientIp("1.1.1.1, 2.2.2.2", undefined, 2)).toBe("1.1.1.1");
    const a = hashIp("2.2.2.2", "salt", new Date("2026-12-04T01:00:00Z"));
    expect(a).not.toContain("2.2.2.2");
    expect(hashIp("2.2.2.2", "salt", new Date("2026-12-05T01:00:00Z"))).not.toBe(a);
  });
});

describe("POST /mcp", () => {
  // tools/list needs no database, so a stub context is enough here.
  const ctx = {
    cfg: { rateLimitPerMin: 30, dailyLimit: 5000, ipSalt: "t", queryTimeoutMs: 1000, maxRows: 200, maxSqlChars: 5000, allowedSchemas: ["pagila"] },
    catalog: { listed: [], relations: new Set(), functions: new Set(), overview: "" },
    guardSql: async () => ({ ok: false, reason: "stub" }),
  } as unknown as Ctx;
  const server = createHttpServer(ctx);
  let url = "";
  beforeAll(async () => {
    await new Promise<void>((r) => server.listen(0, r));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  const post = (id: number, method: string) =>
    fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params: method === "tools/call" ? { name: "list_tables", arguments: {} } : {} }),
    });

  it("gives the 31st request in a minute the friendly message as a tool error", async () => {
    for (let i = 1; i <= 30; i++) expect((await post(i, "tools/list")).status).toBe(200);
    const res = await post(31, "tools/call");
    const body = await res.json();
    expect(body.result).toMatchObject({ isError: true, content: [{ type: "text", text: LIMIT_MESSAGE }] });
  });
});
