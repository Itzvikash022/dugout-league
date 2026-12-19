import { MongoMemoryReplSet } from "mongodb-memory-server";
import { nanoid } from "nanoid";
import { connectDb, closeDb, cols } from "../lib/db";
import { ensureIndexes } from "../lib/indexes";
import { getNextValidBid } from "../lib/auctionMath";
import { DEFAULT_LEAGUE_SETTINGS, type PlayerDoc } from "../lib/types";
import { auctionService } from "../server/auctionService";

async function main() {
  const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  const uri = replSet.getUri();
  const db = await connectDb(uri);
  await ensureIndexes(db);
  const c = cols(db);

  const now = new Date();
  const botIds = Array.from({ length: 6 }, (_, i) => `bot_${i + 1}`);
  for (let i = 0; i < botIds.length; i++) {
    await c.users.insertOne({
      _id: botIds[i],
      email: `bot${i + 1}@sim.local`,
      name: `Bot ${i + 1}`,
      createdAt: now,
      updatedAt: now,
    });
  }

  const leagueId = "sim_league";
  const settings = {
    ...DEFAULT_LEAGUE_SETTINGS,
    maxManagers: 6,
    minSquad: 2,
    maxSquad: 5,
    budget: 50,
    bidTimerSeconds: 15,
    bidResetSeconds: 5,
    interstitialSeconds: 0,
  };

  await c.leagues.insertOne({
    _id: leagueId,
    name: "6-Bot Simulation",
    code: "SIMBOT",
    ownerId: botIds[0],
    status: "LOBBY",
    settings,
    rulesVersion: 1,
    paused: false,
    version: 1,
    createdAt: now,
    updatedAt: now,
  });

  for (let i = 0; i < botIds.length; i++) {
    await c.memberships.insertOne({
      _id: nanoid(10),
      leagueId,
      userId: botIds[i],
      role: i === 0 ? "admin" : "manager",
      teamName: `Team ${i + 1}`,
      teamColor: "#38BDF8",
      budgetRemaining: settings.budget,
      squadCount: 0,
      ready: true,
      main11PlayerIds: [],
      main11LockedAt: null,
      joinedAt: now,
    });
  }

  const players: PlayerDoc[] = Array.from({ length: 24 }, (_, idx) => ({
    _id: `p_${idx + 1}`,
    leagueId,
    name: `Player ${idx + 1}`,
    franchise: ["MI", "RCB", "CSK"][idx % 3],
    role: (["Batter", "Bowler", "All-rounder", "Wicketkeeper"] as const)[idx % 4],
    basePrice: 0.5,
    cricsheetId: null,
    mappingStatus: "unmatched",
    active: true,
    createdAt: now,
  }));
  await c.players.insertMany(players);

  const startRes = await auctionService.startRound(leagueId, botIds[0]);
  if (!startRes.ok) throw new Error(`Start failed: ${startRes.message}`);

  let lotsProcessed = 0;
  while (true) {
    const live = await c.lots.findOne({ leagueId, status: "LIVE" });
    if (!live) {
      const league = await c.leagues.findOne({ _id: leagueId });
      if (league?.status !== "ROUND1") break;
      await auctionService.promoteNextLot(leagueId, 1);
      continue;
    }

    // Random bidding rounds
    const rounds = Math.floor(Math.random() * 5);
    for (let r = 0; r < rounds; r++) {
      const current = await c.lots.findOne({ _id: live._id });
      if (!current || current.status !== "LIVE") break;
      const bot = botIds[Math.floor(Math.random() * botIds.length)];
      const nextAmount = getNextValidBid(current.currentBid, current.bidCount, 0.5, settings.bidLadder);
      await auctionService.placeBid({
        leagueId,
        userId: bot,
        lotId: current._id,
        amount: nextAmount,
        clientBidId: nanoid(10),
      });
    }

    await auctionService.finalizeLot(leagueId, live._id);
    lotsProcessed += 1;
    // Let next lot promote synchronously
    await new Promise((r) => setTimeout(r, 20));
    await auctionService.promoteNextLot(leagueId, 1);
  }

  // Assert invariants
  const members = await c.memberships.find({ leagueId }).toArray();
  const squad = await c.squadPlayers.find({ leagueId }).toArray();
  const ownedPlayerIds = new Set(squad.map((s) => s.playerId));

  if (ownedPlayerIds.size !== squad.length) {
    throw new Error("INVARIANT VIOLATED: Duplicate player ownership detected!");
  }
  for (const m of members) {
    if (m.budgetRemaining < 0) throw new Error(`INVARIANT VIOLATED: Negative budget for ${m.teamName}`);
    if (m.squadCount > settings.maxSquad) throw new Error(`INVARIANT VIOLATED: Squad overflow for ${m.teamName}`);
  }

  console.log(
    `SIMULATION PASSED: ${lotsProcessed} lots processed, ${squad.length} players sold, 0 duplicate owners, 0 negative budgets.`
  );

  auctionService.stopSweeper();
  await closeDb();
  await replSet.stop();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
