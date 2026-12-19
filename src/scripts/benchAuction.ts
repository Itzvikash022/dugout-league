import { performance } from "perf_hooks";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { nanoid } from "nanoid";
import { connectDb, closeDb, cols } from "../lib/db";
import { ensureIndexes } from "../lib/indexes";
import { auctionService } from "../server/auctionService";
import { getNextValidBid } from "../lib/auctionMath";
import { DEFAULT_LEAGUE_SETTINGS, type PlayerDoc } from "../lib/types";

function pct(samples: number[], p: number): number {
  if (samples.length === 0) return 0;
  const sorted = [...samples].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx] * 100) / 100;
}

async function main() {
  const repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  const uri = repl.getUri("bench_ipl");
  const db = await connectDb(uri);
  await ensureIndexes(db);

  const c = cols();
  const leagueId = "bench-league";
  const now = new Date();
  const botIds = Array.from({ length: 6 }, (_, i) => `bot-${i + 1}`);

  for (const id of botIds) {
    await c.users.insertOne({
      _id: id,
      email: `${id}@bench.local`,
      name: `Bot ${id}`,
      avatarColor: "#FF4D4D",
      avatarEmoji: "🏏",
      createdAt: now,
      updatedAt: now,
    });
  }

  await c.leagues.insertOne({
    _id: leagueId,
    name: "Bench League",
    code: "BENCH1",
    ownerId: botIds[0],
    status: "LOBBY",
    settings: { ...DEFAULT_LEAGUE_SETTINGS, bidTimerSeconds: 20, bidResetSeconds: 8 },
    rulesVersion: 1,
    paused: false,
    version: 1,
    createdAt: now,
    updatedAt: now,
  });

  for (const [i, id] of botIds.entries()) {
    await c.memberships.insertOne({
      _id: nanoid(12),
      leagueId,
      userId: id,
      teamName: `Team ${i + 1}`,
      teamColor: "#38BDF8",
      role: i === 0 ? "admin" : "manager",
      budgetRemaining: 100,
      squadCount: 0,
      ready: true,
      main11PlayerIds: [],
      main11LockedAt: null,
      joinedAt: now,
    });
  }

  const players: PlayerDoc[] = Array.from({ length: 20 }, (_, i) => ({
    _id: `p-${i + 1}`,
    leagueId,
    name: `Player ${i + 1}`,
    franchise: i < 10 ? "MI" : "CSK",
    role: "Batter",
    basePrice: 0.5,
    cricsheetId: null,
    mappingStatus: "unmatched",
    active: true,
    createdAt: now,
  }));
  await c.players.insertMany(players);

  const emittedBytes: number[] = [];
  auctionService.setEmitter({
    emitToLeague(_lid, event, payload) {
      if (event === "auction:bid") {
        emittedBytes.push(Buffer.byteLength(JSON.stringify(payload), "utf8"));
      }
    },
  });

  await auctionService.startRound(leagueId, botIds[0]);

  const snapTimes: number[] = [];
  for (let i = 0; i < 10; i++) {
    const t0 = performance.now();
    await auctionService.getSnapshot(leagueId, botIds[0]);
    snapTimes.push(performance.now() - t0);
  }

  const bidTimes: number[] = [];
  let lot = await c.lots.findOne({ leagueId, status: "LIVE" });
  let currentBid = lot?.currentBid ?? 0;
  let bidCount = lot?.bidCount ?? 0;

  for (let round = 0; round < 30; round++) {
    const bidder = botIds[round % botIds.length];
    const nextAmount = getNextValidBid(currentBid, bidCount, 0.5, DEFAULT_LEAGUE_SETTINGS.bidLadder);
    const t0 = performance.now();
    const ack = await auctionService.placeBid({
      leagueId,
      userId: bidder,
      lotId: lot!._id,
      amount: nextAmount,
      clientBidId: `bench-${round}`,
      expectedCurrent: currentBid,
    });
    const dt = performance.now() - t0;
    if (ack.ok) {
      bidTimes.push(dt);
      currentBid = nextAmount;
      bidCount += 1;
    }
  }

  // Concurrent 50-bid burst timing
  const burstAmount = getNextValidBid(currentBid, bidCount, 0.5, DEFAULT_LEAGUE_SETTINGS.bidLadder);
  const tBurst = performance.now();
  const burstResults = await Promise.all(
    Array.from({ length: 50 }, (_, i) =>
      auctionService.placeBid({
        leagueId,
        userId: botIds[i % botIds.length],
        lotId: lot!._id,
        amount: burstAmount,
        clientBidId: `burst-${i}`,
        expectedCurrent: currentBid,
      })
    )
  );
  const burstMs = Math.round((performance.now() - tBurst) * 100) / 100;
  const burstWinners = burstResults.filter((r) => r.ok && r.code === "OK").length;

  console.log(
    JSON.stringify(
      {
        label: process.argv[2] ?? "run",
        bidAckMs: { p50: pct(bidTimes, 50), p95: pct(bidTimes, 95), p99: pct(bidTimes, 99), samples: bidTimes.length },
        snapshotMs: { p50: pct(snapTimes, 50), p95: pct(snapTimes, 95), max: pct(snapTimes, 100) },
        avgEmitPayloadBytes:
          emittedBytes.length > 0
            ? Math.round(emittedBytes.reduce((a, b) => a + b, 0) / emittedBytes.length)
            : 0,
        burst50Bids: { totalMs: burstMs, winners: burstWinners },
        memoryMB: {
          rss: Math.round((process.memoryUsage().rss / 1024 / 1024) * 10) / 10,
          heapUsed: Math.round((process.memoryUsage().heapUsed / 1024 / 1024) * 10) / 10,
        },
      },
      null,
      2
    )
  );

  auctionService.stopSweeper();
  await closeDb();
  await repl.stop();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
