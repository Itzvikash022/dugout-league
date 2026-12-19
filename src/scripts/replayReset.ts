import "dotenv/config";
import { connectDb, closeDb, cols } from "../lib/db";
import { logger } from "../lib/logger";

export function assertSafeReplayDbName(dbName: string): void {
  const lower = dbName.toLowerCase();
  if (!lower.includes("dryrun") && !lower.includes("test")) {
    throw new Error(
      `REFUSED: Database "${dbName}" does not contain "dryrun" or "test". Aborting replay:reset to protect live data.`
    );
  }
}

export async function resetReplayData(dbName?: string): Promise<void> {
  const db = await connectDb();
  const name = dbName ?? db.databaseName;
  assertSafeReplayDbName(name);

  const c = cols(db);
  const [mDel, sDel, rDel] = await Promise.all([
    c.matches.deleteMany({}),
    c.playerMatchStats.deleteMany({}),
    c.ingestionRuns.deleteMany({}),
  ]);
  await c.meta.updateOne(
    { _id: "global" },
    { $set: { statsVersion: 0, lastIngestedAt: null, updatedAt: new Date() } },
    { upsert: true }
  );
  logger.info(
    { db: name, deletedMatches: mDel.deletedCount, deletedStats: sDel.deletedCount, deletedRuns: rDel.deletedCount },
    "Replay data reset complete."
  );
}

if (require.main === module) {
  resetReplayData()
    .then(() => closeDb())
    .catch((err) => {
      logger.error({ err }, "replay:reset failed");
      process.exit(1);
    });
}
