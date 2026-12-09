// The hosted function behind POST /api/ask. Only the Apex36 website may call it: it sends ASK_SHARED_SECRET as
// a bearer token, and applies the per-visitor and daily limits. The monthly spend cap is here (budget.ts).
// Without that secret set, every request is refused. The sample data is read with DATABASE_URL (a login that
// can only read it); the spend ledger is a separate connection, LEDGER_DATABASE_URL, which never runs visitor SQL.
import { createHash, timingSafeEqual } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import pg from "pg";
import { bootstrap } from "../bootstrap.js";
import { QueryTimeout, runGuarded } from "../db.js";
import { ask, type Deps } from "./answer.js";
import { cost, PER_ATTEMPT, reserve, settle } from "./budget.js";
import { forcedWrite, FORCED_QUESTION } from "./forced.js";
import { claude } from "./generate.js";
import { cleanQuestion, tooLong } from "./pairs.js";

const reply = (status: number, body: unknown) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const digest = (s: string) => createHash("sha256").update(s).digest();
const MAX_BODY = 4096;

function allowed(header: string | null): boolean {
  const secret = process.env.ASK_SHARED_SECRET ?? "";
  return secret.length >= 32 && timingSafeEqual(digest(header ?? ""), digest(`Bearer ${secret}`));
}

type Ready = { ctx: Awaited<ReturnType<typeof bootstrap>>; ledger: pg.Pool; client: Anthropic };
let ready: Promise<Ready> | undefined;
const start = (): Promise<Ready> => {
  ready ??= (async () => {
    const url = process.env.LEDGER_DATABASE_URL;
    if (!url) throw new Error("LEDGER_DATABASE_URL is not set");
    return { ctx: await bootstrap(), ledger: new pg.Pool({ connectionString: url, max: 2 }), client: new Anthropic() };
  })().catch((e) => {
    ready = undefined; // try again on the next request instead of caching a failed start
    throw e;
  });
  return ready;
};

export async function POST(req: Request): Promise<Response> {
  if (!allowed(req.headers.get("authorization"))) return reply(401, { error: "Not allowed" });
  const raw = await req.text();
  if (raw.length > MAX_BODY) return reply(413, { error: "That question is too long." });
  let body: { question?: unknown; scenario?: unknown };
  try {
    body = JSON.parse(raw) ?? {};
  } catch {
    return reply(400, { error: "Bad request" });
  }
  const scenario = body.scenario;
  if (scenario !== undefined && scenario !== "write") return reply(400, { error: "Unknown scenario" });
  const question = typeof body.question === "string" ? cleanQuestion(body.question) : "";
  if (scenario === undefined) {
    if (!question) return reply(400, { error: "Type a question first." });
    if (tooLong(question)) return reply(413, { error: "That question is too long." });
  }

  try {
    const { ctx, ledger, client } = await start();

    // No model, no cost: a made-up DELETE goes through the real guard.
    if (scenario === "write") return reply(200, { ...(await forcedWrite(ctx.guardSql)), question: FORCED_QUESTION, simulated: true, costMicros: 0 });

    if (!(await reserve(ledger))) return reply(429, { error: "Demo limit reached for this month." });
    // What to charge: the real cost of each call that answered, nothing for a call the API refused, and the
    // worst case for one whose cost is unknown. A failed correction leaves the larger amount counted.
    let spent = 0;
    const generate = claude(client, ctx.catalog.overview);
    const deps: Deps = {
      generate: async (q, retry) => {
        try {
          const r = await generate(q, retry);
          spent += cost(r.usage);
          return r;
        } catch (e) {
          if (!(e instanceof Anthropic.APIError && e.status)) spent += PER_ATTEMPT;
          throw e;
        }
      },
      guard: ctx.guardSql,
      run: (sql) => runGuarded(ctx.pool, ctx.cfg, sql).then((r) => ({ rows: r.rows, truncated: r.truncated })),
      timedOut: (e) => e instanceof QueryTimeout,
    };
    try {
      const { result } = await ask(deps, question);
      return reply(200, { ...result, question, costMicros: spent });
    } finally {
      await settle(ledger, spent).catch((e) => console.error("[budget]", (e as Error).message.slice(0, 200)));
    }
  } catch (e) {
    console.error("[ask]", (e as Error).message.slice(0, 200));
    return reply(502, { error: "The assistant could not answer." });
  }
}
