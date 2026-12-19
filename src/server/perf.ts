import { monitorEventLoopDelay, performance, type IntervalHistogram } from "perf_hooks";
import type { Request, Response, NextFunction } from "express";
import type { Db, MongoClient } from "mongodb";
import { logger } from "../lib/logger";

const MAX_SAMPLES = 500;
const SLOW_MONGO_MS = Number(process.env.SLOW_MONGO_MS ?? 50);
const EVENT_LOOP_WARN_MS = Number(process.env.EVENT_LOOP_WARN_MS ?? 50);

class SampleWindow {
  private values: number[] = [];
  private cursor = 0;
  count = 0;
  errors = 0;

  push(ms: number, isError = false): void {
    if (this.values.length < MAX_SAMPLES) {
      this.values.push(ms);
    } else {
      this.values[this.cursor] = ms;
      this.cursor = (this.cursor + 1) % MAX_SAMPLES;
    }
    this.count += 1;
    if (isError) this.errors += 1;
  }

  summary() {
    if (this.values.length === 0) {
      return { count: this.count, errors: this.errors, p50: 0, p95: 0, p99: 0, max: 0 };
    }
    const sorted = [...this.values].sort((a, b) => a - b);
    const pick = (p: number) => {
      const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
      return Math.round(sorted[idx] * 100) / 100;
    };
    return {
      count: this.count,
      errors: this.errors,
      p50: pick(50),
      p95: pick(95),
      p99: pick(99),
      max: Math.round(sorted[sorted.length - 1] * 100) / 100,
    };
  }
}

const routeWindows = new Map<string, SampleWindow>();
const bidLatencyWindow = new SampleWindow();
const slowMongoCommands: Array<{
  at: string;
  command: string;
  collection: string;
  durationMs: number;
}> = [];
const MAX_SLOW_MONGO = 50;

let loopHistogram: IntervalHistogram | null = null;
let loopMonitorTimer: NodeJS.Timeout | null = null;
let maxEventLoopLagMs = 0;
let lastBootInfo: {
  dbRttMs: number;
  hostRegion: string;
  atlasRegion: string;
  measuredAt: string;
} | null = null;

function normalizeRouteKey(method: string, rawPath: string): string {
  const pathOnly = rawPath.split("?")[0] ?? rawPath;
  const normalized = pathOnly
    .replace(/\/[A-Za-z0-9_-]{8,}(?=\/|$)/g, "/:id")
    .replace(/\/\d+(?=\/|$)/g, "/:num");
  return `${method} ${normalized}`;
}

export function recordRouteTiming(method: string, path: string, status: number, durationMs: number): void {
  const key = normalizeRouteKey(method, path);
  let win = routeWindows.get(key);
  if (!win) {
    win = new SampleWindow();
    routeWindows.set(key, win);
  }
  win.push(durationMs, status >= 500);
}

export function recordBidLatency(durationMs: number, ok: boolean): void {
  bidLatencyWindow.push(durationMs, !ok);
}

export function requestTimingMiddleware(req: Request, res: Response, next: NextFunction): void {
  const start = performance.now();
  const originalEnd = res.end;

  res.end = function patchedEnd(this: Response, ...args: Parameters<Response["end"]>) {
    const durationMs = performance.now() - start;
    if (!res.headersSent) {
      res.setHeader("Server-Timing", `app;dur=${durationMs.toFixed(1)}`);
    }
    const routePath = req.baseUrl ? `${req.baseUrl}${req.route?.path ?? req.path}` : req.originalUrl;
    recordRouteTiming(req.method, routePath, res.statusCode, durationMs);
    if (durationMs > 250 && !req.originalUrl.startsWith("/_next/")) {
      logger.warn(
        { method: req.method, route: routePath, status: res.statusCode, durationMs: Math.round(durationMs * 10) / 10 },
        "Slow HTTP request"
      );
    }
    return originalEnd.apply(this, args);
  } as Response["end"];

  next();
}

export function attachMongoCommandMonitoring(client: MongoClient): void {
  client.on("commandSucceeded", (ev) => {
    if (ev.duration < SLOW_MONGO_MS) return;
    if (ev.commandName === "ismaster" || ev.commandName === "hello" || ev.commandName === "ping") return;
    const reply = ev.reply as { cursor?: { ns?: string } } | undefined;
    const collection =
      typeof reply?.cursor?.ns === "string"
        ? reply.cursor.ns.split(".").slice(1).join(".")
        : ev.commandName;
    const entry = {
      at: new Date().toISOString(),
      command: ev.commandName,
      collection,
      durationMs: Math.round(ev.duration * 10) / 10,
    };
    slowMongoCommands.unshift(entry);
    if (slowMongoCommands.length > MAX_SLOW_MONGO) slowMongoCommands.pop();
    logger.warn(entry, "Slow MongoDB command");
  });
}

export function startEventLoopMonitor(): void {
  if (loopHistogram) return;
  loopHistogram = monitorEventLoopDelay({ resolution: 20 });
  loopHistogram.enable();
  loopMonitorTimer = setInterval(() => {
    if (!loopHistogram) return;
    const p99Ms = loopHistogram.percentile(99) / 1e6;
    const maxMs = loopHistogram.max / 1e6;
    if (maxMs > maxEventLoopLagMs) maxEventLoopLagMs = maxMs;
    if (maxMs > EVENT_LOOP_WARN_MS) {
      logger.warn(
        { p99Ms: Math.round(p99Ms * 10) / 10, maxMs: Math.round(maxMs * 10) / 10 },
        "Event-loop lag spike detected"
      );
    }
    loopHistogram.reset();
  }, 5000);
  loopMonitorTimer.unref();
}

export function stopEventLoopMonitor(): void {
  if (loopMonitorTimer) {
    clearInterval(loopMonitorTimer);
    loopMonitorTimer = null;
  }
  if (loopHistogram) {
    loopHistogram.disable();
    loopHistogram = null;
  }
}

export function detectHostRegion(): string {
  return (
    process.env.RENDER_REGION ??
    process.env.VERCEL_REGION ??
    process.env.FLY_REGION ??
    process.env.AWS_REGION ??
    process.env.RAILWAY_REGION ??
    "local"
  );
}

export function detectAtlasRegion(uri?: string): string {
  if (!uri) return "unknown";
  if (uri.includes("127.0.0.1") || uri.includes("localhost")) return "local";
  const match = uri.match(/@[^/]*\.mongodb\.net/i);
  if (!match) return "custom";
  return "atlas (region not encoded in SRV URI — check Atlas UI)";
}

export async function measureBootDbRtt(db: Db, uri?: string): Promise<{
  dbRttMs: number;
  hostRegion: string;
  atlasRegion: string;
  measuredAt: string;
}> {
  // Warm up one ping, then measure average of 3 pings
  await db.command({ ping: 1 });
  const samples: number[] = [];
  for (let i = 0; i < 3; i++) {
    const t0 = performance.now();
    await db.command({ ping: 1 });
    samples.push(performance.now() - t0);
  }
  const avg = samples.reduce((a, b) => a + b, 0) / samples.length;
  lastBootInfo = {
    dbRttMs: Math.round(avg * 100) / 100,
    hostRegion: detectHostRegion(),
    atlasRegion: detectAtlasRegion(uri),
    measuredAt: new Date().toISOString(),
  };
  logger.info(lastBootInfo, "Boot DB RTT & region check");
  return lastBootInfo;
}

export function getPerfSnapshot() {
  const routes: Record<string, ReturnType<SampleWindow["summary"]>> = {};
  for (const [k, v] of routeWindows.entries()) {
    routes[k] = v.summary();
  }
  const mem = process.memoryUsage();
  return {
    uptimeSeconds: Math.round(process.uptime()),
    boot: lastBootInfo,
    memoryMB: {
      rss: Math.round((mem.rss / 1024 / 1024) * 10) / 10,
      heapUsed: Math.round((mem.heapUsed / 1024 / 1024) * 10) / 10,
      heapTotal: Math.round((mem.heapTotal / 1024 / 1024) * 10) / 10,
    },
    eventLoop: {
      maxLagMs: Math.round(maxEventLoopLagMs * 10) / 10,
      warnThresholdMs: EVENT_LOOP_WARN_MS,
    },
    bidAckLatencyMs: bidLatencyWindow.summary(),
    routes,
    slowMongoCommands: slowMongoCommands.slice(0, 20),
  };
}
