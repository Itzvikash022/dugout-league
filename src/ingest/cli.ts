import "dotenv/config";
import { connectDb, closeDb } from "../lib/db";
import { ensureIndexes } from "../lib/indexes";
import { logger } from "../lib/logger";
import { runIngestion } from "./index";

function getFlagValue(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx !== -1 && idx + 1 < args.length) return args[idx + 1];
  const prefix = `${flag}=`;
  const found = args.find((a) => a.startsWith(prefix));
  return found ? found.slice(prefix.length) : undefined;
}

async function main() {
  const args = process.argv.slice(2);
  const history = args.includes("--history");
  const force = args.includes("--force");
  const replay = args.includes("--replay");
  const season = getFlagValue(args, "--season");
  const until = getFlagValue(args, "--until");
  const archivePath = getFlagValue(args, "--archive") ?? process.env.CRICSHEET_ARCHIVE_PATH;

  const db = await connectDb();
  await ensureIndexes(db);

  const result = await runIngestion({
    trigger: "cli",
    history,
    force,
    replay,
    season,
    until,
    archivePath,
  });

  logger.info(result, "Ingestion run completed");
  await closeDb();

  if (result.status === "failed") {
    process.exit(1);
  }
}

main().catch((err) => {
  logger.error({ err }, "Ingestion CLI crashed");
  process.exit(1);
});
