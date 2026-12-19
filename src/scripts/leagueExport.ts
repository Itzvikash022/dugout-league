import "dotenv/config";
import fs from "fs";
import path from "path";
import { connectDb, closeDb, cols } from "../lib/db";

export async function exportLeagueByCode(codeRaw: string) {
  const code = codeRaw.trim().toUpperCase();
  const c = cols();
  const league = await c.leagues.findOne({ code });
  if (!league) {
    throw new Error(`League with code "${code}" not found.`);
  }
  const leagueId = league._id;

  const [memberships, players, lots, bids, squadPlayers, scoringRules, nominations, votes, auditLogs] =
    await Promise.all([
      c.memberships.find({ leagueId }).toArray(),
      c.players.find({ leagueId }).toArray(),
      c.lots.find({ leagueId }).toArray(),
      c.bids.find({ leagueId }).toArray(),
      c.squadPlayers.find({ leagueId }).toArray(),
      c.scoringRules.find({ leagueId }).toArray(),
      c.nominations.find({ leagueId }).toArray(),
      c.votes.find({ leagueId }).toArray(),
      c.auditLogs.find({ leagueId }).toArray(),
    ]);

  const userIds = Array.from(new Set(memberships.map((m) => m.userId)));
  const users =
    userIds.length > 0
      ? await c.users
          .find({ _id: { $in: userIds } }, { projection: { pinHash: 0 } })
          .toArray()
      : [];

  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    league,
    users,
    memberships,
    players,
    lots,
    bids,
    squadPlayers,
    scoringRules,
    nominations,
    votes,
    auditLogs,
  };
}

async function main() {
  const code = process.argv[2];
  const outArg = process.argv[3];
  if (!code) {
    console.error("Usage: npm run league:export -- <LEAGUE_CODE> [output.json]");
    process.exit(1);
  }
  await connectDb();
  try {
    const bundle = await exportLeagueByCode(code);
    const outPath = path.resolve(
      outArg ?? `league-${bundle.league.code}-${Date.now()}.json`
    );
    fs.writeFileSync(outPath, JSON.stringify(bundle, null, 2), "utf8");
    console.log(
      `Exported league "${bundle.league.name}" (${bundle.league.code}) to ${outPath}\n` +
        `  members=${bundle.memberships.length} players=${bundle.players.length} lots=${bundle.lots.length} bids=${bundle.bids.length} squads=${bundle.squadPlayers.length}`
    );
  } finally {
    await closeDb();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
