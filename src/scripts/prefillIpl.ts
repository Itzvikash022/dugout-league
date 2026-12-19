import "dotenv/config";
import { connectDb, closeDb, cols } from "../lib/db";
import { prefillLeaguePlayersFromCricsheet } from "../lib/prefillPlayers";

async function main() {
  const db = await connectDb();
  const c = cols(db);
  const leagues = await c.leagues.find({}, { projection: { _id: 1, name: 1, code: 1 } }).toArray();

  for (const league of leagues) {
    const result = await prefillLeaguePlayersFromCricsheet({
      leagueId: league._id,
      perTeam: 25,
    });
    console.log(`League "${league.name}" (${league.code}):`, result);
  }

  await closeDb();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
