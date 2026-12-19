import { cols } from "../lib/db";
import { logger } from "../lib/logger";

export const ACTIVE_KEEPALIVE_STATUSES = ["LOBBY", "ROUND1", "UNSOLD_REVIEW", "ROUND2"] as const;
const TEN_MINUTES_MS = 10 * 60 * 1000;

export function isPublicHttpUrl(rawUrl?: string | null): boolean {
  if (!rawUrl) return false;
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== "https:" && u.protocol !== "http:") return false;
    const host = u.hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host === "0.0.0.0" || host === "::1") {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export interface KeepAliveTickOptions {
  keepAliveUrl?: string | null;
  hasActiveLeague: () => Promise<boolean>;
  fetchFn?: typeof fetch;
}

export async function runKeepAliveTick(opts: KeepAliveTickOptions): Promise<boolean> {
  const baseUrl = opts.keepAliveUrl?.trim().replace(/\/+$/, "");
  if (!baseUrl || !isPublicHttpUrl(baseUrl)) {
    return false;
  }

  const active = await opts.hasActiveLeague();
  if (!active) {
    logger.debug("Keep-alive skipped: no active lobby or auction league");
    return false;
  }

  const target = `${baseUrl}/healthz`;
  const doFetch = opts.fetchFn ?? fetch;
  try {
    const res = await doFetch(target, { method: "GET" });
    logger.debug({ target, status: res.status }, "Keep-alive ping sent");
    return res.ok;
  } catch (err) {
    logger.debug({ err, target }, "Keep-alive ping failed");
    return false;
  }
}

export function startKeepAliveScheduler(): NodeJS.Timeout | null {
  const url = process.env.KEEPALIVE_URL?.trim();
  if (!url) return null;
  if (!isPublicHttpUrl(url)) {
    logger.warn({ KEEPALIVE_URL: url }, "KEEPALIVE_URL ignored because it is not a public URL");
    return null;
  }

  const tick = () => {
    runKeepAliveTick({
      keepAliveUrl: url,
      hasActiveLeague: async () => {
        const hit = await cols()
          .leagues.findOne(
            { status: { $in: [...ACTIVE_KEEPALIVE_STATUSES] } },
            { projection: { _id: 1 } }
          );
        return Boolean(hit);
      },
    }).catch(() => {});
  };

  logger.info({ intervalMs: TEN_MINUTES_MS }, "Keep-alive scheduler enabled for active auctions");
  return setInterval(tick, TEN_MINUTES_MS);
}
