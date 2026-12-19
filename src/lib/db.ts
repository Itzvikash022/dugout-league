import { MongoClient, Db, ClientSession } from "mongodb";
import { attachMongoCommandMonitoring } from "../server/perf";
import type {
  AuditLogDoc,
  BidDoc,
  CommentDoc,
  IngestionRunDoc,
  LeagueDoc,
  LockDoc,
  LotDoc,
  MatchDoc,
  MembershipDoc,
  MetaDoc,
  NominationDoc,
  NotificationDoc,
  NotificationPrefsDoc,
  PlayerCatalogDoc,
  PlayerDoc,
  PlayerMatchStatsDoc,
  PushSubscriptionDoc,
  RuleProposalDoc,
  ScoringRulesDoc,
  SessionDoc,
  SquadPlayerDoc,
  UserDoc,
  VerificationTokenDoc,
  VoteDoc,
} from "./types";

let client: MongoClient | null = null;
let dbInstance: Db | null = null;

export async function connectDb(uriOverride?: string): Promise<Db> {
  if (dbInstance && !uriOverride) return dbInstance;
  const uri = uriOverride ?? process.env.MONGODB_URI;
  if (!uri) {
    throw new Error("MONGODB_URI is not configured in environment");
  }
  const c = new MongoClient(uri, {
    maxPoolSize: Number(process.env.MONGO_MAX_POOL_SIZE ?? 25),
    minPoolSize: Number(process.env.MONGO_MIN_POOL_SIZE ?? 5),
    serverSelectionTimeoutMS: 8000,
    monitorCommands: true,
    compressors: ["zlib"],
  });
  attachMongoCommandMonitoring(c);
  await c.connect();
  client = c;
  dbInstance = c.db();
  return dbInstance;
}

export function getDb(): Db {
  if (!dbInstance) {
    throw new Error("Database not connected yet. Call connectDb() first.");
  }
  return dbInstance;
}

export function getClient(): MongoClient {
  if (!client) {
    throw new Error("Database client not connected yet.");
  }
  return client;
}

export async function closeDb(): Promise<void> {
  if (client) {
    await client.close();
    client = null;
    dbInstance = null;
  }
}

export function cols(db: Db = getDb()) {
  return {
    users: db.collection<UserDoc>("users"),
    sessions: db.collection<SessionDoc>("sessions"),
    verificationTokens: db.collection<VerificationTokenDoc>("verification_tokens"),
    leagues: db.collection<LeagueDoc>("leagues"),
    memberships: db.collection<MembershipDoc>("memberships"),
    playerCatalog: db.collection<PlayerCatalogDoc>("playerCatalog"),
    players: db.collection<PlayerDoc>("players"),
    lots: db.collection<LotDoc>("lots"),
    bids: db.collection<BidDoc>("bids"),
    votes: db.collection<VoteDoc>("votes"),
    nominations: db.collection<NominationDoc>("nominations"),
    squadPlayers: db.collection<SquadPlayerDoc>("squadPlayers"),
    matches: db.collection<MatchDoc>("matches"),
    playerMatchStats: db.collection<PlayerMatchStatsDoc>("playerMatchStats"),
    scoringRules: db.collection<ScoringRulesDoc>("scoringRules"),
    ruleProposals: db.collection<RuleProposalDoc>("ruleProposals"),
    notifications: db.collection<NotificationDoc>("notifications"),
    notificationPrefs: db.collection<NotificationPrefsDoc>("notificationPrefs"),
    pushSubscriptions: db.collection<PushSubscriptionDoc>("pushSubscriptions"),
    auditLogs: db.collection<AuditLogDoc>("auditLogs"),
    ingestionRuns: db.collection<IngestionRunDoc>("ingestionRuns"),
    locks: db.collection<LockDoc>("locks"),
    meta: db.collection<MetaDoc>("meta"),
    comments: db.collection<CommentDoc>("comments"),
  };
}

export async function withTransaction<T>(
  fn: (session: ClientSession) => Promise<T>
): Promise<T> {
  const c = getClient();
  const session = c.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

export async function getMetaStatsVersion(db: Db = getDb()): Promise<{ statsVersion: number; lastIngestedAt: Date | null }> {
  const meta = await cols(db).meta.findOne({ _id: "global" });
  return {
    statsVersion: meta?.statsVersion ?? 0,
    lastIngestedAt: meta?.lastIngestedAt ?? null,
  };
}

export async function bumpStatsVersion(db: Db = getDb()): Promise<number> {
  const res = await cols(db).meta.findOneAndUpdate(
    { _id: "global" },
    {
      $inc: { statsVersion: 1 },
      $set: { lastIngestedAt: new Date(), updatedAt: new Date() },
    },
    { upsert: true, returnDocument: "after" }
  );
  return res?.statsVersion ?? 1;
}
