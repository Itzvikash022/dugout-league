import { Db } from "mongodb";
import { cols } from "./db";

export async function ensureIndexes(db: Db): Promise<void> {
  const c = cols(db);

  await Promise.all([
    c.users.createIndex({ email: 1 }, { unique: true }),
    c.users.createIndex({ username: 1 }, { unique: true, sparse: true }),
    c.users.createIndex({ identifier: 1 }, { unique: true, sparse: true }),
    c.playerCatalog.createIndex({ franchise: 1, normalizedName: 1 }, { unique: true }),
    c.sessions.createIndex({ tokenHash: 1 }, { unique: true }),
    c.sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    c.verificationTokens.createIndex({ tokenHash: 1 }, { unique: true }),
    c.verificationTokens.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),

    c.leagues.createIndex({ code: 1 }, { unique: true }),
    c.leagues.createIndex({ status: 1 }),

    c.memberships.createIndex({ leagueId: 1, userId: 1 }, { unique: true }),
    c.memberships.createIndex({ userId: 1 }),

    c.players.createIndex({ leagueId: 1, franchise: 1 }),
    c.players.createIndex({ leagueId: 1, mappingStatus: 1 }),
    c.players.createIndex({ cricsheetId: 1 }),

    c.lots.createIndex({ leagueId: 1, round: 1, order: 1 }),
    c.lots.createIndex({ leagueId: 1, status: 1 }),
    // Partial unique index: at most ONE LIVE lot per league
    c.lots.createIndex(
      { leagueId: 1 },
      { unique: true, partialFilterExpression: { status: "LIVE" }, name: "one_live_lot_per_league" }
    ),

    c.bids.createIndex({ lotId: 1, clientBidId: 1 }, { unique: true }),
    c.bids.createIndex({ lotId: 1, at: -1 }),
    c.bids.createIndex({ leagueId: 1, lotId: 1, at: -1 }),

    c.votes.createIndex({ type: 1, subjectId: 1, userId: 1 }, { unique: true }),

    c.nominations.createIndex({ leagueId: 1, playerId: 1 }, { unique: true }),

    c.squadPlayers.createIndex({ leagueId: 1, playerId: 1 }, { unique: true }),
    c.squadPlayers.createIndex({ leagueId: 1, userId: 1 }),

    c.matches.createIndex({ season: 1, date: -1 }),

    c.playerMatchStats.createIndex(
      { matchId: 1, cricsheetPlayerId: 1, isSuperOver: 1 },
      { unique: true }
    ),
    c.playerMatchStats.createIndex({ matchId: 1, isSuperOver: 1 }),
    c.playerMatchStats.createIndex({ cricsheetPlayerId: 1 }),

    c.scoringRules.createIndex({ leagueId: 1, version: -1 }, { unique: true }),
    c.ruleProposals.createIndex(
      { leagueId: 1 },
      { unique: true, partialFilterExpression: { status: "OPEN" }, name: "one_open_rule_proposal_per_league" }
    ),
    c.ruleProposals.createIndex({ leagueId: 1, createdAt: -1 }),

    c.notifications.createIndex({ userId: 1, at: -1 }),
    c.pushSubscriptions.createIndex({ endpoint: 1 }, { unique: true }),
    c.auditLogs.createIndex({ leagueId: 1, at: -1 }),
    c.ingestionRuns.createIndex({ startedAt: -1 }),

    // TTL index on locks
    c.locks.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),

    c.comments.createIndex({ leagueId: 1, matchId: 1, at: 1 }),
  ]);

  await c.meta.updateOne(
    { _id: "global" },
    { $setOnInsert: { statsVersion: 0, lastIngestedAt: null, updatedAt: new Date() } },
    { upsert: true }
  );
}
