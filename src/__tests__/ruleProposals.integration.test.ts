import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { connectDb, closeDb, cols } from "../lib/db";
import { ensureIndexes } from "../lib/indexes";
import { DEFAULT_LEAGUE_SETTINGS, DEFAULT_SCORING_RULES } from "../lib/types";
import {
  castRuleVote,
  createRuleProposal,
  expireStaleProposals,
  withdrawRuleProposal,
} from "../server/ruleProposalService";

describe("Majority-vote Rule Proposals (MongoMemoryReplSet)", () => {
  let replSet: MongoMemoryReplSet;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    const db = await connectDb(replSet.getUri());
    await ensureIndexes(db);
  });

  afterAll(async () => {
    await closeDb();
    await replSet.stop();
  });

  async function seedLeague(id: string, managerCount: number, freezeAtSeason = false, status: "LOBBY" | "SEASON" = "LOBBY") {
    const c = cols();
    const now = new Date();
    const uids = Array.from({ length: managerCount }, (_, i) => `${id}_u${i + 1}`);
    await c.users.insertMany(uids.map((u) => ({ _id: u, email: `${u}@t.local`, name: u, createdAt: now, updatedAt: now })));
    await c.leagues.insertOne({
      _id: id,
      name: `League ${id}`,
      code: id.toUpperCase().slice(0, 6),
      ownerId: uids[0],
      status,
      settings: {
        ...DEFAULT_LEAGUE_SETTINGS,
        rulePermissionMode: "majority",
        freezeRulesAtSeasonStart: freezeAtSeason,
      },
      rulesVersion: 1,
      paused: false,
      version: 1,
      createdAt: now,
      updatedAt: now,
    });
    await c.memberships.insertMany(
      uids.map((u, idx) => ({
        _id: `${id}_m${idx}`,
        leagueId: id,
        userId: u,
        role: idx === 0 ? "admin" : "manager",
        teamName: `T${idx + 1}`,
        teamColor: "#fff",
        budgetRemaining: 100,
        squadCount: 0,
        ready: true,
        main11PlayerIds: [],
        main11LockedAt: null,
        joinedAt: now,
      }))
    );
    return uids;
  }

  it("passes on majority, blocks double vote & non-members, applies atomically once on concurrent final votes", async () => {
    const uids = await seedLeague("rp1", 4); // need 3 yes votes
    const draft = JSON.parse(JSON.stringify(DEFAULT_SCORING_RULES));
    draft.wicket.value = 30;

    const createRes = await createRuleProposal({
      leagueId: "rp1",
      userId: uids[0],
      userName: uids[0],
      rules: draft,
      note: "Boost wickets",
    });
    expect(createRes.ok).toBe(true);
    const pid = createRes.data!.proposal._id;

    // Only one open proposal allowed
    const dup = await createRuleProposal({ leagueId: "rp1", userId: uids[1], userName: uids[1], rules: draft });
    expect(dup.code).toBe("ALREADY_OPEN");

    // Double vote blocked (proposer already voted yes)
    const dbl = await castRuleVote({ leagueId: "rp1", proposalId: pid, userId: uids[0], choice: "yes", onApplied: () => {} });
    expect(dbl.code).toBe("DOUBLE_VOTE");

    // Non-member blocked
    const non = await castRuleVote({ leagueId: "rp1", proposalId: pid, userId: "outsider", choice: "yes", onApplied: () => {} });
    expect(non.code).toBe("FORBIDDEN");

    // One more yes (now 2/3)
    const v2 = await castRuleVote({ leagueId: "rp1", proposalId: pid, userId: uids[1], choice: "yes", onApplied: () => {} });
    expect(v2.code).toBe("OK");

    // Concurrent final votes from uids[2] and uids[3] -> apply EXACTLY ONCE
    let appliedCount = 0;
    await Promise.all([
      castRuleVote({ leagueId: "rp1", proposalId: pid, userId: uids[2], choice: "yes", onApplied: () => { appliedCount += 1; } }),
      castRuleVote({ leagueId: "rp1", proposalId: pid, userId: uids[3], choice: "yes", onApplied: () => { appliedCount += 1; } }),
    ]);
    expect(appliedCount).toBe(1);

    const lg = await cols().leagues.findOne({ _id: "rp1" });
    expect(lg?.rulesVersion).toBe(2);
    const historyCount = await cols().scoringRules.countDocuments({ leagueId: "rp1" });
    expect(historyCount).toBe(1); // v2 appended in this test
  });

  it("rejects when majority is mathematically impossible", async () => {
    const uids = await seedLeague("rp2", 4); // need 3 yes; 2 no rejects
    const createRes = await createRuleProposal({
      leagueId: "rp2",
      userId: uids[0],
      userName: uids[0],
      rules: DEFAULT_SCORING_RULES,
    });
    const pid = createRes.data!.proposal._id;
    await castRuleVote({ leagueId: "rp2", proposalId: pid, userId: uids[1], choice: "no", onApplied: () => {} });
    const r2 = await castRuleVote({ leagueId: "rp2", proposalId: pid, userId: uids[2], choice: "no", onApplied: () => {} });
    expect(r2.code).toBe("REJECTED");
    const doc = await cols().ruleProposals.findOne({ _id: pid });
    expect(doc?.status).toBe("REJECTED");
  });

  it("expires stale proposals and allows proposer withdraw", async () => {
    const uids = await seedLeague("rp3", 3);
    const p1 = await createRuleProposal({ leagueId: "rp3", userId: uids[0], userName: uids[0], rules: DEFAULT_SCORING_RULES });
    await cols().ruleProposals.updateOne({ _id: p1.data!.proposal._id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    const expiredCount = await expireStaleProposals("rp3");
    expect(expiredCount).toBe(1);

    const p2 = await createRuleProposal({ leagueId: "rp3", userId: uids[1], userName: uids[1], rules: DEFAULT_SCORING_RULES });
    const wd = await withdrawRuleProposal({ leagueId: "rp3", proposalId: p2.data!.proposal._id, userId: uids[1], isAdmin: false });
    expect(wd.code).toBe("WITHDRAWN");
  });

  it("respects freeze-at-season-start in majority mode", async () => {
    const uids = await seedLeague("rp4", 3, true, "SEASON");
    const res = await createRuleProposal({
      leagueId: "rp4",
      userId: uids[0],
      userName: uids[0],
      rules: DEFAULT_SCORING_RULES,
    });
    expect(res.ok).toBe(false);
    expect(res.code).toBe("FROZEN");
  });
});
