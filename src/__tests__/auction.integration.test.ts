import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { connectDb, closeDb, cols } from "../lib/db";
import { ensureIndexes } from "../lib/indexes";
import { DEFAULT_LEAGUE_SETTINGS } from "../lib/types";
import { auctionService } from "../server/auctionService";

describe("Auction Engine Integration (MongoMemoryReplSet)", () => {
  let replSet: MongoMemoryReplSet;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    const db = await connectDb(replSet.getUri());
    await ensureIndexes(db);
  });

  afterAll(async () => {
    auctionService.stopSweeper();
    await closeDb();
    await replSet.stop();
  });

  it("handles 50 simultaneous bids -> exactly 1 winner and double finalize is a no-op", async () => {
    const c = cols();
    const now = new Date();
    const leagueId = "int_l1";
    const users = Array.from({ length: 5 }, (_, i) => `u_${i}`);
    await c.users.insertMany(users.map((u) => ({ _id: u, email: `${u}@t.com`, name: u, createdAt: now, updatedAt: now })));
    await c.leagues.insertOne({
      _id: leagueId,
      name: "Concurrency League",
      code: "CONC01",
      ownerId: users[0],
      status: "LOBBY",
      settings: { ...DEFAULT_LEAGUE_SETTINGS, minSquad: 1, maxSquad: 5, budget: 20, defaultBasePrice: 1, interstitialSeconds: 0 },
      rulesVersion: 1,
      paused: false,
      version: 1,
      createdAt: now,
      updatedAt: now,
    });
    await c.memberships.insertMany(
      users.map((u, idx) => ({
        _id: `mem_${idx}`,
        leagueId,
        userId: u,
        role: idx === 0 ? "admin" : "manager",
        teamName: `T${idx}`,
        teamColor: "#fff",
        budgetRemaining: 20,
        squadCount: 0,
        ready: true,
        main11PlayerIds: [],
        main11LockedAt: null,
        joinedAt: now,
      }))
    );
    await c.players.insertOne({
      _id: "pl_1",
      leagueId,
      name: "Star",
      franchise: "MI",
      role: "Batter",
      basePrice: 1,
      cricsheetId: null,
      mappingStatus: "unmatched",
      active: true,
      createdAt: now,
    });

    await auctionService.startRound(leagueId, users[0]);
    const lot = (await c.lots.findOne({ leagueId, status: "LIVE" }))!;

    // Fire 50 simultaneous bids at 1.00 Cr
    const results = await Promise.all(
      Array.from({ length: 50 }, (_, i) =>
        auctionService.placeBid({
          leagueId,
          userId: users[i % users.length],
          lotId: lot._id,
          amount: 1,
          clientBidId: `cbid_${i}`,
          expectedCurrent: 0,
        })
      )
    );

    const winners = results.filter((r) => r.ok);
    expect(winners.length).toBe(1);

    // Skip vote rejected after first bid
    const skipRes = await auctionService.proposeOrCastSkipVote(leagueId, users[1], lot._id, "yes");
    expect(skipRes.ok).toBe(false);

    // Double finalize is a no-op
    await auctionService.finalizeLot(leagueId, lot._id);
    await auctionService.finalizeLot(leagueId, lot._id);
    const soldDocs = await c.squadPlayers.find({ leagueId, playerId: "pl_1" }).toArray();
    expect(soldDocs.length).toBe(1);
  });

  it("enforces unanimous End Auction vote and irreversible AUCTION_CLOSED", async () => {
    const c = cols();
    const now = new Date();
    const leagueId = "int_endvote";
    await c.leagues.insertOne({
      _id: leagueId,
      name: "EndVote League",
      code: "ENDV01",
      ownerId: "e1",
      status: "UNSOLD_REVIEW",
      settings: DEFAULT_LEAGUE_SETTINGS,
      rulesVersion: 1,
      paused: false,
      version: 1,
      createdAt: now,
      updatedAt: now,
    });
    await c.memberships.insertMany([
      { _id: "em1", leagueId, userId: "e1", role: "admin", teamName: "E1", teamColor: "#fff", budgetRemaining: 100, squadCount: 0, ready: true, main11PlayerIds: [], main11LockedAt: null, joinedAt: now },
      { _id: "em2", leagueId, userId: "e2", role: "manager", teamName: "E2", teamColor: "#000", budgetRemaining: 100, squadCount: 0, ready: true, main11PlayerIds: [], main11LockedAt: null, joinedAt: now },
    ]);

    const openRes = await auctionService.openEndVote(leagueId, "e1");
    expect(openRes.ok).toBe(true);
    let lg = await c.leagues.findOne({ _id: leagueId });
    expect(lg?.status).toBe("UNSOLD_REVIEW"); // 1 of 2 not unanimous

    const closeRes = await auctionService.castEndVote(leagueId, "e2", "yes");
    expect(closeRes.code).toBe("CLOSED");
    lg = await c.leagues.findOne({ _id: leagueId });
    expect(lg?.status).toBe("AUCTION_CLOSED");
  });
});
