/**
 * Local and Docker HTTP server: a thin Node adapter around the shared Web handler
 * in src/web.ts (the same handler the Vercel functions in api/ use).
 */
import { createServer, type IncomingMessage, type Server } from "node:http";
import { bootstrap } from "../bootstrap.js";
import type { Ctx } from "../context.js";
import type { RateLimiter } from "../ratelimit.js";
import { createWebHandler } from "../web.js";

async function toRequest(req: IncomingMessage): Promise<Request> {
  const chunks: Buffer[] = [];
  if (req.method !== "GET" && req.method !== "HEAD") for await (const c of req) chunks.push(c as Buffer);
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(", ") : v);
  return new Request(`http://${req.headers.host ?? "localhost"}${req.url ?? "/"}`, {
    method: req.method,
    headers,
    body: chunks.length ? Buffer.concat(chunks) : undefined,
  });
}

export function createHttpServer(ctx: Ctx, limiter?: RateLimiter): Server {
  const handle = createWebHandler(async () => ctx, limiter);
  return createServer(async (req, res) => {
    const response = await handle(await toRequest(req));
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const ctx = await bootstrap();
  const httpServer = createHttpServer(ctx);
  httpServer.listen(ctx.cfg.port, () => process.stdout.write(`mcp-postgres-demo: listening on :${ctx.cfg.port} (POST /mcp, GET /healthz)\n`));
  process.on("SIGTERM", () => httpServer.close(() => void ctx.pool.end().then(() => process.exit(0))));
}
