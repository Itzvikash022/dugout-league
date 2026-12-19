import "dotenv/config";
import fs from "fs";
import path from "path";
import type { AnyBulkWriteOperation, Collection, Document } from "mongodb";
import { connectDb, closeDb, cols } from "../lib/db";

const DATE_KEYS = new Set([
  "createdAt",
  "updatedAt",
  "joinedAt",
  "main11LockedAt",
  "pausedAt",
  "lastHeartbeatAt",
  "lastSoldAt",
  "endsAt",
  "at",
  "acquiredAt",
  "expiresAt",
  "resolvedAt",
]);

function reviveDates<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map((item) => reviveDates(item)) as unknown as T;
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (DATE_KEYS.has(k) && typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v)) {
        out[k] = new Date(v);
      } else {
        out[k] = reviveDates(v);
      }
    }
    return out as T;
  }
  return value;
}

async function upsertMany<T extends Document & { _id: string }>(
  collection: Collection<T>,
  docs: T[],
  dryRun: boolean
): Promise<number> {
  if (docs.length === 0) return 0;
  if (dryRun) return docs.length;
  const ops: AnyBulkWriteOperation<T>[] = docs.map((doc) => ({
    replaceOne: {
      filter: { _id: doc._id } as never,
      replacement: doc,
      upsert: true,
    },
  }));
  await collection.bulkWrite(ops, { ordered: false });
  return docs.length;
}

export async function importLeagueBundle(rawBundle: Record<string, unknown>, dryRun = false) {
  const bundle = reviveDates(rawBundle) as {
    league: Document & { _id: string; code: string; name: string };
    users?: Array<Document & { _id: string; email?: string }>;
    memberships?: Array<Document & { _id: string }>;
    players?: Array<Document & { _id: string }>;
    lots?: Array<Document & { _id: string }>;
    bids?: Array<Document & { _id: string }>;
    squadPlayers?: Array<Document & { _id: string }>;
    scoringRules?: Array<Document & { _id: string }>;
    nominations?: Array<Document & { _id: string }>;
    votes?: Array<Document & { _id: string }>;
    auditLogs?: Array<Document & { _id: string }>;
  };

  if (!bundle?.league?._id) {
    throw new Error("Invalid export bundle: missing league._id");
  }

  const c = cols();
  const counts = {
    league: 1,
    users: bundle.users?.length ?? 0,
    memberships: bundle.memberships?.length ?? 0,
    players: bundle.players?.length ?? 0,
    lots: bundle.lots?.length ?? 0,
    bids: bundle.bids?.length ?? 0,
    squadPlayers: bundle.squadPlayers?.length ?? 0,
    scoringRules: bundle.scoringRules?.length ?? 0,
    nominations: bundle.nominations?.length ?? 0,
    votes: bundle.votes?.length ?? 0,
    auditLogs: bundle.auditLogs?.length ?? 0,
  };

  if (!dryRun) {
    // Users: insert-if-absent by _id (preserve existing cloud users & their pinHash)
    if (bundle.users && bundle.users.length > 0) {
      const userOps: AnyBulkWriteOperation<Document & { _id: string }>[] = bundle.users.map((u) => ({
        updateOne: {
          filter: { _id: u._id } as never,
          update: { $setOnInsert: u },
          upsert: true,
        },
      }));
      await c.users.bulkWrite(userOps as never, { ordered: false }).catch(() => {});
    }

    await c.leagues.replaceOne({ _id: bundle.league._id }, bundle.league as never, { upsert: true });
    await Promise.all([
      upsertMany(c.memberships as never, bundle.memberships ?? [], false),
      upsertMany(c.players as never, bundle.players ?? [], false),
      upsertMany(c.lots as never, bundle.lots ?? [], false),
      upsertMany(c.bids as never, bundle.bids ?? [], false),
      upsertMany(c.squadPlayers as never, bundle.squadPlayers ?? [], false),
      upsertMany(c.scoringRules as never, bundle.scoringRules ?? [], false),
      upsertMany(c.nominations as never, bundle.nominations ?? [], false),
      upsertMany(c.votes as never, bundle.votes ?? [], false),
      upsertMany(c.auditLogs as never, bundle.auditLogs ?? [], false),
    ]);
  }

  return { dryRun, leagueCode: bundle.league.code, leagueName: bundle.league.name, counts };
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const fileArg = args.find((a) => !a.startsWith("--"));
  if (!fileArg) {
    console.error("Usage: npm run league:import -- <export.json> [--dry-run]");
    process.exit(1);
  }
  const fullPath = path.resolve(fileArg);
  const raw = JSON.parse(fs.readFileSync(fullPath, "utf8"));

  await connectDb();
  try {
    const result = await importLeagueBundle(raw, dryRun);
    console.log(
      `${dryRun ? "[DRY RUN] Would import" : "Imported"} league "${result.leagueName}" (${result.leagueCode}):\n` +
        JSON.stringify(result.counts, null, 2)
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
