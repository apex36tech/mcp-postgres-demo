/** All settings come from the environment. See .env.example. */
function int(name: string, fallback: number): number {
  const v = process.env[name];
  if (v === undefined || v === "") return fallback;
  const n = Number.parseInt(v, 10);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`${name} must be a positive integer`);
  return n;
}

export type Config = {
  databaseUrl: string;
  allowedSchemas: string[];
  maxRows: number;
  queryTimeoutMs: number;
  maxSqlChars: number;
  port: number;
  rateLimitPerMin: number;
  dailyLimit: number;
  ipSalt: string;
  poolMax: number;
};

export function loadConfig(): Config {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is not set (use the read-only role)");
  return {
    databaseUrl,
    allowedSchemas: (process.env.ALLOWED_SCHEMAS ?? "pagila").split(",").map((s) => s.trim()).filter(Boolean),
    maxRows: int("MAX_ROWS", 200),
    queryTimeoutMs: int("QUERY_TIMEOUT_MS", 5000),
    maxSqlChars: int("MAX_SQL_CHARS", 5000),
    port: int("PORT", 8080),
    rateLimitPerMin: int("RATE_LIMIT_PER_MIN", 30),
    dailyLimit: int("DAILY_LIMIT", 5000),
    ipSalt: process.env.LABS_IP_SALT ?? "apex36-labs",
    poolMax: int("POOL_MAX", 5),
  };
}
