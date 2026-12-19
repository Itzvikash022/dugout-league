import fs from "fs";
import path from "path";
import { Worker } from "worker_threads";
import { logger } from "../lib/logger";
import type { IngestionRunDoc } from "../lib/types";
import type { IngestionOptions } from "./index";

/**
 * Run Cricsheet archive download/unzip/parse inside a dedicated Worker thread
 * so the main Node event loop (and live auction timers) never block.
 */
export async function runIngestionInWorker(
  opts: IngestionOptions
): Promise<IngestionRunDoc> {
  const compiledWorker = path.resolve(__dirname, "worker.js");
  const { onComplete, ...serializableOpts } = opts;

  if (!fs.existsSync(compiledWorker)) {
    // Fallback when invoked directly via tsx without compiled dist/
    logger.warn("Compiled ingestion worker not found; running inline");
    const { runIngestion } = await import("./index");
    return runIngestion(opts);
  }

  return new Promise<IngestionRunDoc>((resolve, reject) => {
    const worker = new Worker(compiledWorker, {
      workerData: {
        mongoUri: process.env.MONGODB_URI,
        opts: serializableOpts,
      },
    });

    let settled = false;

    worker.on("message", (msg: { ok: boolean; run?: IngestionRunDoc; error?: string }) => {
      if (settled) return;
      settled = true;
      if (msg.ok && msg.run) {
        if (onComplete && msg.run.status === "success") {
          onComplete(0, msg.run.added, msg.run.updated);
        }
        resolve(msg.run);
      } else {
        reject(new Error(msg.error ?? "Ingestion worker failed"));
      }
    });

    worker.on("error", (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });

    worker.on("exit", (code) => {
      if (settled) return;
      settled = true;
      if (code !== 0) {
        reject(new Error(`Ingestion worker exited with code ${code}`));
      }
    });
  });
}
