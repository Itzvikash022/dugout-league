import { parentPort, workerData } from "worker_threads";
import { connectDb, closeDb } from "../lib/db";
import { runIngestion, type IngestionOptions } from "./index";

async function main() {
  const payload = workerData as {
    mongoUri?: string;
    opts: Omit<IngestionOptions, "onComplete">;
  };
  await connectDb(payload.mongoUri);
  try {
    const run = await runIngestion(payload.opts);
    parentPort?.postMessage({ ok: true, run });
  } catch (err) {
    parentPort?.postMessage({ ok: false, error: (err as Error).message });
  } finally {
    await closeDb();
  }
}

main().catch((err) => {
  parentPort?.postMessage({ ok: false, error: (err as Error).message });
  process.exit(1);
});
