/**
 * The hosted endpoint as one Web-standard handler (Request in, Response out).
 * Vercel functions (api/) and the local Node server (src/transports/http.ts) both
 * call it, so the code that is tested is the code that is deployed.
 *
 *   POST /mcp     MCP over Streamable HTTP, stateless: a fresh server and transport
 *                 per request, no session store, so instances need no shared state.
 *   GET  /healthz opens a database connection, so the website can show "waking up"
 *                 during a cold start. CORS only for apex36tech.com.
 */
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { Ctx } from "./context.js";
import { readOnly } from "./db.js";
import { clientIp, hashIp, LIMIT_MESSAGE, RateLimiter } from "./ratelimit.js";
import { buildServer } from "./server.js";

const HEALTH_ORIGINS = new Set(["https://www.apex36tech.com", "https://apex36tech.com"]);
const MAX_BODY_BYTES = 64 * 1024;
/** Postgres "too many connections": the role's connection limit is the natural cap on database load. */
const TOO_MANY_CONNECTIONS = "53300";

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

/** The reply for a request over a limit: a tool error for tools/call (the assistant shows it), a JSON-RPC error otherwise. */
export function limitReply(body: unknown): Response {
  const msg = Array.isArray(body) ? body[0] : body;
  const id = (msg as { id?: unknown })?.id ?? null;
  if ((msg as { method?: string })?.method === "tools/call") {
    return json(200, { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: LIMIT_MESSAGE }], isError: true } });
  }
  return json(429, { jsonrpc: "2.0", id, error: { code: -32000, message: LIMIT_MESSAGE } });
}

function isTooManyConnections(e: unknown): boolean {
  return (e as { code?: string })?.code === TOO_MANY_CONNECTIONS || /too many connections/i.test(String((e as Error)?.message));
}

export function createWebHandler(getCtx: () => Promise<Ctx>, limiter?: RateLimiter) {
  let rl = limiter;

  return async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    let body: unknown;
    try {
      if (url.pathname === "/healthz" || url.pathname === "/api/healthz") {
        const origin = request.headers.get("origin");
        const cors: Record<string, string> =
          origin && HEALTH_ORIGINS.has(origin) ? { "access-control-allow-origin": origin, vary: "Origin" } : {};
        if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...cors, "access-control-allow-methods": "GET" } });
        const ctx = await getCtx();
        await readOnly(ctx.pool, ctx.cfg.queryTimeoutMs, "select 1");
        return json(200, { ok: true }, cors);
      }

      if (url.pathname !== "/mcp" && url.pathname !== "/api/mcp") return json(404, { error: "not found" });
      if (request.method !== "POST") {
        return json(405, { jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed." }, id: null });
      }

      const text = await request.text();
      if (Buffer.byteLength(text) > MAX_BODY_BYTES) return json(413, { jsonrpc: "2.0", error: { code: -32600, message: "Request too large" }, id: null });
      try {
        body = JSON.parse(text);
      } catch {
        return json(400, { jsonrpc: "2.0", error: { code: -32700, message: "Parse error" }, id: null });
      }

      const ctx = await getCtx();
      rl ??= new RateLimiter(ctx.cfg.rateLimitPerMin, ctx.cfg.dailyLimit);
      const caller = hashIp(clientIp(request.headers.get("x-forwarded-for") ?? undefined, request.headers.get("x-real-ip") ?? undefined), ctx.cfg.ipSalt);
      if (!rl.take(caller)) return limitReply(body);

      const server = buildServer({ ...ctx, caller });
      const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      await server.connect(transport);
      try {
        return await transport.handleRequest(request, { parsedBody: body });
      } finally {
        void transport.close();
        void server.close();
      }
    } catch (e) {
      if (isTooManyConnections(e)) return body === undefined ? json(503, { ok: false, error: LIMIT_MESSAGE }) : limitReply(body);
      console.error(`request failed: ${(e as Error).message}`);
      return json(500, { jsonrpc: "2.0", error: { code: -32603, message: "Internal server error" }, id: null });
    }
  };
}

/** Bootstraps once per instance, and again on the next request if start-up failed. */
export function lazy<T>(make: () => Promise<T>): () => Promise<T> {
  let p: Promise<T> | undefined;
  return () => {
    p ??= make().catch((e) => {
      p = undefined;
      throw e;
    });
    return p;
  };
}
