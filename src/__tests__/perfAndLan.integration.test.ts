import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { nanoid } from "nanoid";
import { connectDb, closeDb, cols } from "../lib/db";
import { ensureIndexes } from "../lib/indexes";
import { auctionService } from "../server/auctionService";
import { getNextValidBid } from "../lib/auctionMath";
import { createSession, deleteSession, getUserFromToken, invalidateUserCache } from "../server/auth";
import { LruCache } from "../lib/lru";
import { exportLeagueByCode } from "../scripts/leagueExport";
import { importLeagueBundle } from "../scripts/leagueImport";
import { DEFAULT_LEAGUE_SETTINGS, type AuctionBidDelta, type AuctionSoldDelta, type PlayerDoc } from "../lib/types";

describe("Performance Engine, Delta Sync & LAN Transfer (MongoMemoryReplSet)", () => {
  let repl1: MongoMemoryReplSet;
  let repl2: MongoMemoryReplSet;
  let uri1: string;
  let uri2: string;

  beforeAll(async () => {
    repl1 = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    uri1 = repl1.getUri("perf_test_db1");
    const db = await connectDb(uri1);
    await ensureIndexes(db);
  });

  afterAll(async () => {
    auctionService.stopSweeper();
    await closeDb();
    if (repl1) await repl1.stop();
    if (repl2) await repl2.stop();
  });

  it("commits bids in memory, emits compact deltas, and agrees with Mongo after flush", async () => {
    const c = cols();
    const leagueId = "wb-league";
    const now = new Date();
    const users = ["wb-u1", "wb-u2"];
    for (const id of users) {
      await c.users.insertOne({
        _id: id,
        email: `${id}@test.local`,
        name: id,
        avatarColor: "#FF4D4D",
        avatarEmoji: "🏏",
        createdAt: now,
        updatedAt: now,
      });
    }
    await c.leagues.insertOne({
      _id: leagueId,
      name: "Write Behind League",
      code: "WBTST1",
      ownerId: users[0],
      status: "LOBBY",
      settings: { ...DEFAULT_LEAGUE_SETTINGS, bidTimerSeconds: 20, bidResetSeconds: 8 },
      rulesVersion: 1,
      paused: false,
      version: 1,
      createdAt: now,
      updatedAt: now,
    });
    for (const [i, id] of users.entries()) {
      await c.memberships.insertOne({
        _id: nanoid(12),
        leagueId,
        userId: id,
        role: i === 0 ? "admin" : "manager",
        teamName: `Team ${i + 1}`,
        teamColor: "#38BDF8",
        budgetRemaining: 100,
        squadCount: 0,
        ready: true,
        main11PlayerIds: [],
        main11LockedAt: null,
        joinedAt: now,
      });
    }
    const players: PlayerDoc[] = [
      {
        _id: "wb-p1",
        leagueId,
        name: "Kohli Test",
        franchise: "RCB",
        role: "Batter",
        basePrice: 0.5,
        cricsheetId: null,
        mappingStatus: "unmatched",
        active: true,
        createdAt: now,
      },
    ];
    await c.players.insertMany(players);

    const emitted: Array<{ event: string; payload: unknown }> = [];
    auctionService.setEmitter({
      emitToLeague(_lid, event, payload) {
        emitted.push({ event, payload });
      },
    });

    await auctionService.startRound(leagueId, users[0]);
    const lotBefore = await c.lots.findOne({ leagueId, status: "LIVE" });
    expect(lotBefore).not.toBeNull();

    let currentBid = lotBefore!.currentBid;
    let bidCount = lotBefore!.bidCount;
    for (let i = 0; i < 6; i++) {
      const next = getNextValidBid(currentBid, bidCount, 0.5, DEFAULT_LEAGUE_SETTINGS.bidLadder);
      const ack = await auctionService.placeBid({
        leagueId,
        userId: users[i % 2],
        lotId: lotBefore!._id,
        amount: next,
        clientBidId: `wb-bid-${i}`,
        expectedCurrent: currentBid,
      });
      expect(ack.ok).toBe(true);
      currentBid = next;
      bidCount += 1;
    }

    // Verify compact delta emitted (not full snapshot)
    const bidEvents = emitted.filter((e) => e.event === "auction:bid");
    expect(bidEvents.length).toBe(6);
    const sampleDelta = bidEvents[0].payload as AuctionBidDelta;
    expect(sampleDelta.type).toBe("bid");
    expect(Buffer.byteLength(JSON.stringify(sampleDelta), "utf8")).toBeLessThan(500);

    // Flush write-behind queue and assert memory == Mongo
    await auctionService.flushLeague(leagueId);
    const lotAfter = await c.lots.findOne({ _id: lotBefore!._id });
    const persistedBids = await c.bids.countDocuments({ lotId: lotBefore!._id });
    expect(lotAfter?.currentBid).toBe(currentBid);
    expect(lotAfter?.bidCount).toBe(6);
    expect(persistedBids).toBe(6);

    // Finalized sale durability + batched sold delta
    const soldAck = await auctionService.finalizeLot(leagueId, lotBefore!._id);
    expect(soldAck.ok).toBe(true);
    const soldEvent = emitted.find((e) => e.event === "auction:sold")?.payload as AuctionSoldDelta;
    expect(soldEvent?.type).toBe("sold");
    expect(soldEvent.budgetUpdates.length).toBe(1);

    // Simulate process restart: clear memory and confirm SOLD state persists
    auctionService.clearMemoryState(leagueId);
    const reloadedLot = await c.lots.findOne({ _id: lotBefore!._id });
    expect(reloadedLot?.status).toBe("SOLD");
    expect(reloadedLot?.finalPrice).toBe(currentBid);
    const squadCount = await c.squadPlayers.countDocuments({ leagueId });
    expect(squadCount).toBe(1);
  });

  it("auto-pauses with recoveryWarning on boot after simulated crash", async () => {
    const c = cols();
    const leagueId = "crash-league";
    const oldHb = new Date(Date.now() - 15_000);
    await c.users.insertOne({
      _id: "cr-u1",
      email: "cr1@test.local",
      name: "CR User",
      avatarColor: "#22C55E",
      avatarEmoji: "🔥",
      createdAt: oldHb,
      updatedAt: oldHb,
    });
    await c.leagues.insertOne({
      _id: leagueId,
      name: "Crash League",
      code: "CRASH1",
      ownerId: "cr-u1",
      status: "ROUND1",
      settings: DEFAULT_LEAGUE_SETTINGS,
      rulesVersion: 1,
      paused: false,
      lastHeartbeatAt: oldHb,
      version: 2,
      createdAt: oldHb,
      updatedAt: oldHb,
    });
    await c.memberships.insertOne({
      _id: nanoid(12),
      leagueId,
      userId: "cr-u1",
      role: "admin",
      teamName: "CR XI",
      teamColor: "#22C55E",
      budgetRemaining: 100,
      squadCount: 0,
      ready: true,
      main11PlayerIds: [],
      main11LockedAt: null,
      joinedAt: oldHb,
    });
    await c.lots.insertOne({
      _id: "cr-lot-1",
      leagueId,
      playerId: "cr-p1",
      round: 1,
      order: 1,
      status: "LIVE",
      currentBid: 1.0,
      currentBidderId: "cr-u1",
      bidCount: 1,
      endsAt: new Date(Date.now() + 20_000),
      finalPrice: null,
      winnerId: null,
      version: 3,
      updatedAt: oldHb,
    });

    auctionService.clearMemoryState(leagueId);
    await auctionService.recoverOnBoot();

    const leagueAfter = await c.leagues.findOne({ _id: leagueId });
    expect(leagueAfter?.paused).toBe(true);
    expect(leagueAfter?.recoveryWarning).toContain("200ms");
  });

  it("caches session-to-user lookups and invalidates on logout/profile update", async () => {
    const cache = new LruCache<string, number>(2, 5000);
    cache.set("a", 1);
    cache.set("b", 2);
    cache.get("a"); // refresh a
    cache.set("c", 3); // evicts b
    expect(cache.get("b")).toBeUndefined();
    expect(cache.get("a")).toBe(1);

    const { token } = await createSession("wb-u1");
    const u1 = await getUserFromToken(token);
    expect(u1?._id).toBe("wb-u1");
    invalidateUserCache("wb-u1");
    await deleteSession(token);
    const uAfter = await getUserFromToken(token);
    expect(uAfter).toBeNull();
  });

  it("exports a league from LAN DB and imports identically into a fresh DB", async () => {
    const bundle = await exportLeagueByCode("WBTST1");
    expect(bundle.league.code).toBe("WBTST1");
    expect(bundle.squadPlayers.length).toBe(1);
    expect(bundle.bids.length).toBe(6);

    // Import into a completely separate fresh replica set DB
    await closeDb();
    repl2 = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    uri2 = repl2.getUri("perf_test_db2");
    const db2 = await connectDb(uri2);
    await ensureIndexes(db2);

    const dry = await importLeagueBundle(bundle as unknown as Record<string, unknown>, true);
    expect(dry.dryRun).toBe(true);
    expect(await cols().leagues.countDocuments({})).toBe(0);

    const res = await importLeagueBundle(bundle as unknown as Record<string, unknown>, false);
    expect(res.dryRun).toBe(false);
    expect(await cols().leagues.countDocuments({ code: "WBTST1" })).toBe(1);
    expect(await cols().squadPlayers.countDocuments({ leagueId: bundle.league._id })).toBe(1);
    expect(await cols().bids.countDocuments({ leagueId: bundle.league._id })).toBe(6);

    const m1 = await cols().memberships.findOne({ leagueId: bundle.league._id, userId: "wb-u2" });
    const origM1 = bundle.memberships.find((m) => m.userId === "wb-u2");
    expect(m1?.budgetRemaining).toBe(origM1?.budgetRemaining);
    expect(m1?.squadCount).toBe(origM1?.squadCount);
  });
});
