import "dotenv/config";
import { connectDb, closeDb } from "../lib/db";
import { ensureIndexes } from "../lib/indexes";
import { logger } from "../lib/logger";

async function main() {
  const db = await connectDb();
  await ensureIndexes(db);
  logger.info("MongoDB indexes ensured successfully.");
  await closeDb();
}

main().catch((err) => {
  logger.error({ err }, "Migration failed");
  process.exit(1);
});
