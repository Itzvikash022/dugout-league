import "dotenv/config";
import fs from "fs";
import http from "http";
import https from "https";
import express from "express";
import compression from "compression";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import cors from "cors";
import next from "next";
import { Server as SocketIOServer } from "socket.io";
import { connectDb, cols } from "./src/lib/db";
import { ensureIndexes } from "./src/lib/indexes";
import { logger } from "./src/lib/logger";
import { attachUser, checkRateLimit, extractTokenFromCookieHeader, getUserFromToken } from "./src/server/auth";
import { auctionService } from "./src/server/auctionService";
import { createApiRouter } from "./src/server/apiRouter";
import { placeBidSchema } from "./src/lib/validation";
import { startKeepAliveScheduler } from "./src/server/keepAlive";
import {
  measureBootDbRtt,
  requestTimingMiddleware,
  startEventLoopMonitor,
  stopEventLoopMonitor,
} from "./src/server/perf";
import { getLanJoinInfo, isLanMode, printLanBanner } from "./src/server/lan";

const dev = process.env.NODE_ENV !== "production";
const port = Number(process.env.PORT ?? 3000);

async function bootstrap() {
  startEventLoopMonitor();

  const db = await connectDb();
  await measureBootDbRtt(db, process.env.MONGODB_URI);
  await ensureIndexes(db);

  const nextApp = next({ dev, dir: process.cwd() });
  const handle = nextApp.getRequestHandler();
  await nextApp.prepare();

  const app = express();
  const lanInfo = getLanJoinInfo(port);
  const server =
    lanInfo.httpsConfigured && process.env.LAN_HTTPS_CERT && process.env.LAN_HTTPS_KEY
      ? https.createServer(
          {
            cert: fs.readFileSync(process.env.LAN_HTTPS_CERT),
            key: fs.readFileSync(process.env.LAN_HTTPS_KEY),
          },
          app
        )
      : http.createServer(app);

  // Tune HTTP keep-alive for lower latency on repeated requests
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  const io = new SocketIOServer(server, {
    cors: {
      origin: true,
      credentials: true,
    },
    transports: ["websocket", "polling"],
    pingInterval: 10_000,
    pingTimeout: 5_000,
    perMessageDeflate: {
      threshold: 1024,
    },
  });

  const emitToLeague = (leagueId: string, event: string, payload: unknown) => {
    io.to(`league:${leagueId}`).emit(event, payload);
  };

  auctionService.setEmitter({ emitToLeague });
  await auctionService.recoverOnBoot();
  auctionService.startSweeper();

  // Authenticate Socket.IO handshake using the same httpOnly session cookie (cached via 60s LRU)
  io.use(async (socket, nextErr) => {
    try {
      const token = extractTokenFromCookieHeader(socket.handshake.headers.cookie);
      const user = await getUserFromToken(token);
      if (!user) {
        return nextErr(new Error("UNAUTHENTICATED"));
      }
      socket.data.user = user;
      nextErr();
    } catch {
      nextErr(new Error("AUTH_ERROR"));
    }
  });

  io.on("connection", (socket) => {
    const user = socket.data.user as { _id: string; name: string };

    socket.on("league:join", async (leagueId: string, ack?: (res: unknown) => void) => {
      if (typeof leagueId !== "string" || !leagueId) return;
      const member = await cols().memberships.findOne(
        { leagueId, userId: user._id },
        { projection: { _id: 1 } }
      );
      if (!member) {
        ack?.({ ok: false, code: "FORBIDDEN", message: "Not a member of this league." });
        return;
      }
      socket.join(`league:${leagueId}`);
      socket.data.leagueId = leagueId;
      try {
        const snapshot = await auctionService.getSnapshot(leagueId, user._id);
        socket.emit("auction:snapshot", snapshot);
        ack?.({ ok: true, snapshot });
      } catch {
        ack?.({ ok: false, code: "ERROR", message: "Failed to load auction snapshot." });
      }
    });

    socket.on("auction:bid", async (payload: unknown, ack?: (res: unknown) => void) => {
      const leagueId = (payload as { leagueId?: string })?.leagueId ?? socket.data.leagueId;
      if (!leagueId) return ack?.({ ok: false, code: "BAD_REQUEST", message: "Missing league." });
      if (!checkRateLimit(`bid:${user._id}`, 10, 2000)) {
        return ack?.({ ok: false, code: "RATE_LIMIT", message: "Too many bids. Slow down." });
      }
      const parsed = placeBidSchema.safeParse(payload);
      if (!parsed.success) {
        return ack?.({ ok: false, code: "INVALID_AMOUNT", message: "Invalid bid payload." });
      }
      const res = await auctionService.placeBid({
        leagueId,
        userId: user._id,
        ...parsed.data,
      });
      ack?.(res);
    });

    socket.on("perf:ping", (clientSentAt: number, ack?: (res: unknown) => void) => {
      ack?.({ clientSentAt, serverTime: Date.now() });
    });

    socket.on(
      "auction:skip:propose",
      async (payload: { leagueId?: string; lotId?: string; choice?: "yes" | "no" }, ack?: (res: unknown) => void) => {
        const leagueId = payload?.leagueId ?? socket.data.leagueId;
        if (!leagueId || !payload?.lotId) return;
        const res = await auctionService.proposeOrCastSkipVote(leagueId, user._id, payload.lotId, payload.choice ?? "yes");
        ack?.(res);
      }
    );

    socket.on(
      "auction:endvote:open",
      async (payload: { leagueId?: string }, ack?: (res: unknown) => void) => {
        const leagueId = payload?.leagueId ?? socket.data.leagueId;
        if (!leagueId) return;
        const res = await auctionService.openEndVote(leagueId, user._id);
        ack?.(res);
      }
    );

    socket.on(
      "auction:endvote:cast",
      async (payload: { leagueId?: string; choice?: "yes" | "no" }, ack?: (res: unknown) => void) => {
        const leagueId = payload?.leagueId ?? socket.data.leagueId;
        if (!leagueId) return;
        const res = await auctionService.castEndVote(leagueId, user._id, payload.choice === "no" ? "no" : "yes");
        ack?.(res);
      }
    );
  });

  app.use(requestTimingMiddleware);
  app.use(compression({ threshold: 1024 }));
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    })
  );
  app.use(cors({ origin: true, credentials: true }));
  app.use(cookieParser());
  app.use(express.json({ limit: "4mb" }));
  app.use(attachUser);

  // Root /healthz endpoint (unauthenticated, cheap ping for Render health checks & wake-up)
  app.get("/healthz", async (_req, res) => {
    try {
      await db.command({ ping: 1 });
      res.status(200).json({ ok: true, uptime: process.uptime(), time: new Date().toISOString() });
    } catch {
      res.status(503).json({ ok: false, uptime: process.uptime(), time: new Date().toISOString() });
    }
  });

  // Let Next.js App Router handle /api/share/* routes (next/og ImageResponse)
  app.use("/api/share", (req, res) => {
    return handle(req, res);
  });

  app.use("/api", createApiRouter(emitToLeague));

  app.all("*", (req, res) => {
    return handle(req, res);
  });

  const bindHost = isLanMode() ? "0.0.0.0" : undefined;
  const onListen = () => {
    logger.info({ port, host: bindHost ?? "default", lanMode: lanInfo.enabled }, `Dugout League server listening on ${lanInfo.url}`);
    if (lanInfo.enabled) {
      printLanBanner(lanInfo).catch(() => {});
    }
  };
  if (bindHost) {
    server.listen(port, bindHost, onListen);
  } else {
    server.listen(port, onListen);
  }

  // Periodic heartbeat for active auction recovery detection (in-memory checked; zero scans when idle)
  const hb = setInterval(() => {
    cols()
      .leagues.updateMany(
        { status: { $in: ["ROUND1", "ROUND2"] }, paused: false },
        { $set: { lastHeartbeatAt: new Date() } },
        { writeConcern: { w: 1 } }
      )
      .catch(() => {});
  }, 2000);
  hb.unref();

  // Opt-in keep-alive (pings public KEEPALIVE_URL/healthz every 10 min ONLY while an auction/lobby is active)
  const keepAliveTimer = startKeepAliveScheduler();

  const shutdown = async () => {
    clearInterval(hb);
    if (keepAliveTimer) clearInterval(keepAliveTimer);
    stopEventLoopMonitor();
    auctionService.stopSweeper();
    await auctionService.flushAll().catch(() => {});
    server.close(() => process.exit(0));
  };

  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

bootstrap().catch((err) => {
  logger.error({ err }, "Server failed to start");
  process.exit(1);
});
