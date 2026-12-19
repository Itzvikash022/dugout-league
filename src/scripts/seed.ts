import "dotenv/config";
import { nanoid } from "nanoid";
import { connectDb, closeDb, cols, bumpStatsVersion } from "../lib/db";
import { ensureIndexes } from "../lib/indexes";
import { DEFAULT_LEAGUE_SETTINGS, DEFAULT_SCORING_RULES, type PlayerDoc } from "../lib/types";
import { logger } from "../lib/logger";

const SAMPLE_PLAYERS: Array<{ name: string; franchise: string; role: PlayerDoc["role"]; basePrice: number; cricId: string }> = [
  { name: "Rohit Sharma", franchise: "MI", role: "Batter", basePrice: 2.0, cricId: "p_rohit" },
  { name: "Jasprit Bumrah", franchise: "MI", role: "Bowler", basePrice: 2.0, cricId: "p_bumrah" },
  { name: "Suryakumar Yadav", franchise: "MI", role: "Batter", basePrice: 2.0, cricId: "p_sky" },
  { name: "Hardik Pandya", franchise: "MI", role: "All-rounder", basePrice: 2.0, cricId: "p_hardik" },
  { name: "Virat Kohli", franchise: "RCB", role: "Batter", basePrice: 2.0, cricId: "p_kohli" },
  { name: "Mohammed Siraj", franchise: "RCB", role: "Bowler", basePrice: 1.5, cricId: "p_siraj" },
  { name: "Rajat Patidar", franchise: "RCB", role: "Batter", basePrice: 1.0, cricId: "p_patidar" },
  { name: "MS Dhoni", franchise: "CSK", role: "Wicketkeeper", basePrice: 1.5, cricId: "p_dhoni" },
  { name: "Ruturaj Gaikwad", franchise: "CSK", role: "Batter", basePrice: 1.5, cricId: "p_ruturaj" },
  { name: "Ravindra Jadeja", franchise: "CSK", role: "All-rounder", basePrice: 2.0, cricId: "p_jadeja" },
  { name: "Sunil Narine", franchise: "KKR", role: "All-rounder", basePrice: 2.0, cricId: "p_narine" },
  { name: "Andre Russell", franchise: "KKR", role: "All-rounder", basePrice: 2.0, cricId: "p_russell" },
  { name: "Rinku Singh", franchise: "KKR", role: "Batter", basePrice: 1.0, cricId: "p_rinku" },
  { name: "Pat Cummins", franchise: "SRH", role: "Bowler", basePrice: 2.0, cricId: "p_cummins" },
  { name: "Travis Head", franchise: "SRH", role: "Batter", basePrice: 1.5, cricId: "p_head" },
  { name: "Heinrich Klaasen", franchise: "SRH", role: "Wicketkeeper", basePrice: 2.0, cricId: "p_klaasen" },
  { name: "Sanju Samson", franchise: "RR", role: "Wicketkeeper", basePrice: 1.5, cricId: "p_sanju" },
  { name: "Yashasvi Jaiswal", franchise: "RR", role: "Batter", basePrice: 1.5, cricId: "p_jaiswal" },
  { name: "Rishabh Pant", franchise: "DC", role: "Wicketkeeper", basePrice: 2.0, cricId: "p_pant" },
  { name: "Kuldeep Yadav", franchise: "DC", role: "Bowler", basePrice: 1.5, cricId: "p_kuldeep" },
  { name: "Shubman Gill", franchise: "GT", role: "Batter", basePrice: 2.0, cricId: "p_gill" },
  { name: "Rashid Khan", franchise: "GT", role: "Bowler", basePrice: 2.0, cricId: "p_rashid" },
  { name: "KL Rahul", franchise: "LSG", role: "Wicketkeeper", basePrice: 1.5, cricId: "p_kl" },
  { name: "Arshdeep Singh", franchise: "PBKS", role: "Bowler", basePrice: 1.5, cricId: "p_arshdeep" },
];

async function main() {
  const db = await connectDb();
  await ensureIndexes(db);
  const c = cols(db);

  const existing = await c.leagues.findOne({ code: "DEMO26" });
  if (existing) {
    logger.info("Seed league DEMO26 already exists. Skipping.");
    await closeDb();
    return;
  }

  const now = new Date();
  const teamDefs = [
    { name: "Vikas", email: "vikas@demo.local", teamName: "Mumbai Mavericks", color: "#38BDF8" },
    { name: "Aarav", email: "aarav@demo.local", teamName: "Royal Strikers", color: "#FF4D4D" },
    { name: "Rohan", email: "rohan@demo.local", teamName: "Yellow Storm", color: "#FBBF24" },
    { name: "Kabir", email: "kabir@demo.local", teamName: "Night Knights", color: "#A78BFA" },
    { name: "Neha", email: "neha@demo.local", teamName: "Deccan Blazers", color: "#22C55E" },
    { name: "Diya", email: "diya@demo.local", teamName: "Titan Force", color: "#FB7185" },
  ];

  const userIds: string[] = [];
  for (const t of teamDefs) {
    const uid = nanoid(10);
    await c.users.updateOne(
      { email: t.email },
      { $setOnInsert: { _id: uid, email: t.email, name: t.name, avatarColor: t.color, avatarEmoji: "🏏", createdAt: now, updatedAt: now } },
      { upsert: true }
    );
    const u = await c.users.findOne({ email: t.email });
    userIds.push(u!._id);
  }

  const leagueId = nanoid(10);
  await c.leagues.insertOne({
    _id: leagueId,
    name: "Floodlight Friends 2026 (Demo)",
    code: "DEMO26",
    ownerId: userIds[0],
    status: "SEASON",
    settings: { ...DEFAULT_LEAGUE_SETTINGS, minSquad: 3, maxSquad: 15 },
    rulesVersion: 1,
    paused: false,
    version: 1,
    createdAt: now,
    updatedAt: now,
  });

  await c.scoringRules.insertOne({
    _id: nanoid(12),
    leagueId,
    version: 1,
    rules: DEFAULT_SCORING_RULES,
    preset: "balanced",
    changedBy: userIds[0],
    note: "Demo seed rules",
    at: now,
  });

  const playerDocs: PlayerDoc[] = SAMPLE_PLAYERS.map((p) => ({
    _id: nanoid(10),
    leagueId,
    name: p.name,
    franchise: p.franchise,
    role: p.role,
    nationality: "IND",
    basePrice: p.basePrice,
    cricsheetId: p.cricId,
    mappingStatus: "mapped",
    active: true,
    createdAt: now,
  }));
  await c.players.insertMany(playerDocs);

  // Assign 3 players per manager (leave 6 unowned for Regret view!)
  for (let i = 0; i < userIds.length; i++) {
    const assigned = playerDocs.slice(i * 3, i * 3 + 3);
    const spent = assigned.length * 8;
    await c.memberships.insertOne({
      _id: nanoid(12),
      leagueId,
      userId: userIds[i],
      role: i === 0 ? "admin" : "manager",
      teamName: teamDefs[i].teamName,
      teamColor: teamDefs[i].color,
      budgetRemaining: 100 - spent,
      squadCount: assigned.length,
      ready: true,
      main11PlayerIds: [assigned[0]._id],
      main11LockedAt: now,
      joinedAt: now,
    });
    for (const p of assigned) {
      await c.squadPlayers.insertOne({
        _id: nanoid(12),
        leagueId,
        userId: userIds[i],
        playerId: p._id,
        price: 8,
        round: 1,
        acquiredAt: now,
      });
    }
  }

  // Insert 2 sample matches + stats
  const match1 = {
    _id: "demo_m1",
    season: "2026",
    date: "2026-03-22",
    venue: "Wankhede Stadium, Mumbai",
    teams: ["MI", "RCB"] as [string, string],
    outcome: { winner: "MI" },
    sourceHash: "demo1",
    version: 1,
    ingestedAt: now,
  };
  const match2 = {
    _id: "demo_m2",
    season: "2026",
    date: "2026-03-23",
    venue: "M. A. Chidambaram Stadium, Chennai",
    teams: ["CSK", "KKR"] as [string, string],
    outcome: { winner: "CSK" },
    sourceHash: "demo2",
    version: 1,
    ingestedAt: now,
  };
  await c.matches.insertMany([match1, match2]);

  const sampleStats = [
    { matchId: "demo_m1", cricsheetPlayerId: "p_rohit", name: "Rohit Sharma", team: "MI", runs: 54, balls: 32, fours: 6, sixes: 3, wickets: 0, catches: 1 },
    { matchId: "demo_m1", cricsheetPlayerId: "p_bumrah", name: "Jasprit Bumrah", team: "MI", runs: 0, balls: 0, fours: 0, sixes: 0, wickets: 3, catches: 0 },
    { matchId: "demo_m1", cricsheetPlayerId: "p_kohli", name: "Virat Kohli", team: "RCB", runs: 68, balls: 45, fours: 7, sixes: 2, wickets: 0, catches: 1 },
    { matchId: "demo_m2", cricsheetPlayerId: "p_ruturaj", name: "Ruturaj Gaikwad", team: "CSK", runs: 76, balls: 49, fours: 8, sixes: 2, wickets: 0, catches: 0 },
    { matchId: "demo_m2", cricsheetPlayerId: "p_jadeja", name: "Ravindra Jadeja", team: "CSK", runs: 22, balls: 12, fours: 2, sixes: 1, wickets: 2, catches: 2 },
    { matchId: "demo_m2", cricsheetPlayerId: "p_pant", name: "Rishabh Pant", team: "DC", runs: 61, balls: 35, fours: 5, sixes: 4, wickets: 0, catches: 1 }, // unowned regret star!
    { matchId: "demo_m2", cricsheetPlayerId: "p_rashid", name: "Rashid Khan", team: "GT", runs: 15, balls: 8, fours: 1, sixes: 1, wickets: 4, catches: 0 }, // unowned regret star!
  ];

  await c.playerMatchStats.insertMany(
    sampleStats.map((s) => ({
      _id: nanoid(12),
      ...s,
      played: true,
      dismissed: false,
      duck: false,
      legalBalls: s.wickets > 0 ? 24 : 0,
      runsConceded: s.wickets > 0 ? 24 : 0,
      maidens: 0,
      dots: s.wickets > 0 ? 10 : 0,
      wides: 0,
      noBalls: 0,
      stumpings: 0,
      runOuts: 0,
      isSuperOver: false,
      overrides: null,
    }))
  );

  await bumpStatsVersion(db);
  logger.info({ leagueId, code: "DEMO26" }, "Seed complete!");
  await closeDb();
}

main().catch((err) => {
  logger.error({ err }, "Seed failed");
  process.exit(1);
});
