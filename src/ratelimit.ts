/**
 * In-memory rate limits for the hosted endpoint: a fixed one-minute window per
 * caller, plus a daily total per instance. Callers are keyed by a hash of the IP
 * and a salt that changes every UTC day, so no raw IP is kept.
 */
import { createHash } from "node:crypto";

export const LIMIT_MESSAGE =
  "Demo limit reached for now. Try again in a minute, or book a call at https://www.apex36tech.com/strategy-call.";

/**
 * Same rules as the website (lib/rate-limit.ts on apex36-website main, 4 Dec 2026).
 * Proxies append to x-forwarded-for; Cloud Run appends the connecting address as the
 * last entry, so count from the right. TRUSTED_PROXY_HOPS (default 1) is the number of
 * trusted entries at the end; set it to 2 if a load balancer is ever put in front.
 */
export function clientIp(
  xff: string | string[] | undefined,
  realIp: string | string[] | undefined,
  hops = trustedProxyHops(),
): string {
  const header = Array.isArray(xff) ? xff.join(",") : (xff ?? "");
  const entries = header.split(",").map((e) => e.trim()).filter(Boolean);
  if (entries.length >= hops) return entries[entries.length - hops];
  const real = Array.isArray(realIp) ? realIp[0] : realIp;
  return real?.trim() || entries[0] || "unknown";
}

function trustedProxyHops(): number {
  const n = Number(process.env.TRUSTED_PROXY_HOPS);
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

/** Same as the website's hashKey: sha256 of the value and a salt that changes every UTC day. */
export function hashIp(value: string, salt = process.env.LABS_IP_SALT ?? "apex36-labs", now: Date = new Date()): string {
  const day = now.toISOString().slice(0, 10);
  return createHash("sha256").update(`${value}|${salt}:${day}`).digest("hex");
}

export class RateLimiter {
  private minute = new Map<string, { windowStart: number; count: number }>();
  private day = { key: "", count: 0 };

  constructor(
    private perMinute: number,
    private perDay: number,
    private clock: () => number = Date.now,
  ) {}

  /** Counts one request. Returns false when the caller or the instance is over its limit. */
  take(callerKey: string): boolean {
    const now = this.clock();
    const dayKey = new Date(now).toISOString().slice(0, 10);
    if (this.day.key !== dayKey) this.day = { key: dayKey, count: 0 };
    if (this.day.count >= this.perDay) return false;

    const windowStart = now - (now % 60_000);
    const entry = this.minute.get(callerKey);
    if (!entry || entry.windowStart !== windowStart) {
      this.minute.set(callerKey, { windowStart, count: 1 });
      this.day.count++;
      this.prune(windowStart);
      return true;
    }
    if (entry.count >= this.perMinute) return false;
    entry.count++;
    this.day.count++;
    return true;
  }

  private prune(windowStart: number) {
    if (this.minute.size < 10_000) return;
    for (const [k, v] of this.minute) if (v.windowStart !== windowStart) this.minute.delete(k);
  }
}
