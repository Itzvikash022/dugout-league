import { nanoid } from "nanoid";
import { cols, withTransaction } from "../lib/db";
import { clearStandingsCache } from "../lib/scoring";
import { logAudit, notifyLeague } from "./audit";
import type { ActionAck, RulePreset, RuleProposalDoc, ScoringRulesMap } from "../lib/types";

function getNeededYes(totalManagers: number): number {
  return Math.floor(totalManagers / 2) + 1;
}

export async function expireStaleProposals(leagueId?: string): Promise<number> {
  const now = new Date();
  const filter: Record<string, unknown> = { status: "OPEN", expiresAt: { $lte: now } };
  if (leagueId) filter.leagueId = leagueId;

  const stale = await cols().ruleProposals.find(filter).toArray();
  let count = 0;
  for (const p of stale) {
    const res = await cols().ruleProposals.updateOne(
      { _id: p._id, status: "OPEN" },
      { $set: { status: "EXPIRED", resolvedAt: now } }
    );
    if (res.modifiedCount > 0) {
      count += 1;
      await logAudit({
        leagueId: p.leagueId,
        actorId: "system",
        action: "rules.proposal_expired",
        targetId: p._id,
      });
      await notifyLeague(p.leagueId, {
        category: "rules",
        title: "Rule proposal expired",
        body: `Proposal by ${p.proposedByName} expired without reaching majority.`,
        link: `/leagues/${p.leagueId}/admin`,
      });
    }
  }
  return count;
}

export async function createRuleProposal(input: {
  leagueId: string;
  userId: string;
  userName: string;
  rules: ScoringRulesMap;
  preset?: RulePreset;
  note?: string;
}): Promise<ActionAck<{ proposal: RuleProposalDoc }>> {
  const c = cols();
  const { leagueId, userId, userName, rules, preset, note } = input;

  await expireStaleProposals(leagueId);

  const league = await c.leagues.findOne({ _id: leagueId });
  if (!league) return { ok: false, code: "NOT_FOUND", message: "League not found." };

  if (league.settings.freezeRulesAtSeasonStart && ["SEASON", "COMPLETE"].includes(league.status)) {
    return { ok: false, code: "FROZEN", message: "Rules are frozen because the season has started." };
  }

  const member = await c.memberships.findOne({ leagueId, userId });
  if (!member || member.role === "spectator") {
    return { ok: false, code: "FORBIDDEN", message: "Only managers can propose rule changes." };
  }

  const existingOpen = await c.ruleProposals.findOne({ leagueId, status: "OPEN" });
  if (existingOpen) {
    return {
      ok: false,
      code: "ALREADY_OPEN",
      message: "Another rule proposal is already open. Vote on or withdraw it first.",
    };
  }

  const managerCount = await c.memberships.countDocuments({
    leagueId,
    role: { $in: ["admin", "manager"] },
  });
  const now = new Date();
  const expiryHours = league.settings.ruleProposalExpiryHours ?? 24;
  const expiresAt = new Date(now.getTime() + expiryHours * 3600 * 1000);

  const proposal: RuleProposalDoc = {
    _id: nanoid(12),
    leagueId,
    proposedBy: userId,
    proposedByName: userName,
    rules,
    preset: preset ?? "custom",
    note,
    status: "OPEN",
    votes: { [userId]: "yes" }, // Proposer's vote counts as yes
    managerCount: Math.max(1, managerCount),
    createdAt: now,
    expiresAt,
    resolvedAt: null,
  };

  try {
    await c.ruleProposals.insertOne(proposal);
  } catch (err: unknown) {
    if ((err as { code?: number })?.code === 11000) {
      return { ok: false, code: "ALREADY_OPEN", message: "A rule proposal is already open." };
    }
    throw err;
  }

  await logAudit({
    leagueId,
    actorId: userId,
    action: "rules.proposal_created",
    targetId: proposal._id,
    details: { note, expiresAt: expiresAt.toISOString() },
  });

  // Single-manager league auto-passes immediately
  if (getNeededYes(proposal.managerCount) <= 1) {
    await resolvePassedProposal(leagueId, proposal._id, () => {});
    const updated = await c.ruleProposals.findOne({ _id: proposal._id });
    return {
      ok: true,
      code: "PASSED",
      message: "Proposal passed immediately (only 1 manager).",
      data: { proposal: updated ?? proposal },
    };
  }

  await notifyLeague(
    leagueId,
    {
      category: "rules",
      title: "New scoring rule proposal",
      body: `${userName} proposed a scoring rule change${note ? `: ${note}` : ""}. Vote now!`,
      link: `/leagues/${leagueId}/admin`,
    },
    userId
  );

  return { ok: true, code: "OPEN", message: "Rule proposal opened for majority vote.", data: { proposal } };
}

async function resolvePassedProposal(
  leagueId: string,
  proposalId: string,
  onApplied: (rulesVersion: number) => void
): Promise<boolean> {
  const c = cols();
  let appliedVersion: number | null = null;

  await withTransaction(async (session) => {
    const proposal = await c.ruleProposals.findOneAndUpdate(
      { _id: proposalId, leagueId, status: "OPEN" },
      { $set: { status: "PASSED", resolvedAt: new Date() } },
      { session, returnDocument: "after" }
    );
    if (!proposal) return; // Already resolved concurrently

    const league = await c.leagues.findOne({ _id: leagueId }, { session });
    if (!league) return;

    const nextVersion = league.rulesVersion + 1;
    await c.scoringRules.insertOne(
      {
        _id: nanoid(12),
        leagueId,
        version: nextVersion,
        rules: proposal.rules,
        preset: proposal.preset ?? "custom",
        changedBy: proposal.proposedBy,
        note: proposal.note ? `Majority passed: ${proposal.note}` : "Passed by majority vote",
        at: new Date(),
      },
      { session }
    );
    await c.leagues.updateOne(
      { _id: leagueId },
      { $set: { rulesVersion: nextVersion, updatedAt: new Date() }, $inc: { version: 1 } },
      { session }
    );
    await logAudit(
      {
        leagueId,
        actorId: "system",
        action: "rules.proposal_passed",
        targetId: proposalId,
        details: { version: nextVersion },
      },
      session
    );
    appliedVersion = nextVersion;
  });

  if (appliedVersion !== null) {
    clearStandingsCache(leagueId);
    onApplied(appliedVersion);
    await notifyLeague(leagueId, {
      category: "rules",
      title: `Rule proposal PASSED (v${appliedVersion})`,
      body: "Leaderboard has been recalculated with the new scoring rules.",
      link: `/leagues/${leagueId}`,
    });
    return true;
  }
  return false;
}

export async function castRuleVote(input: {
  leagueId: string;
  proposalId: string;
  userId: string;
  choice: "yes" | "no";
  onApplied: (rulesVersion: number) => void;
}): Promise<ActionAck<{ proposal: RuleProposalDoc | null; appliedVersion?: number }>> {
  const c = cols();
  const { leagueId, proposalId, userId, choice, onApplied } = input;

  await expireStaleProposals(leagueId);

  const member = await c.memberships.findOne({ leagueId, userId });
  if (!member || member.role === "spectator") {
    return { ok: false, code: "FORBIDDEN", message: "Only league managers can vote." };
  }

  const league = await c.leagues.findOne({ _id: leagueId });
  if (!league) return { ok: false, code: "NOT_FOUND", message: "League not found." };
  if (league.settings.freezeRulesAtSeasonStart && ["SEASON", "COMPLETE"].includes(league.status)) {
    return { ok: false, code: "FROZEN", message: "Rules are frozen because the season has started." };
  }

  // Atomic check: only set vote if OPEN and user has not voted yet
  const updated = await c.ruleProposals.findOneAndUpdate(
    {
      _id: proposalId,
      leagueId,
      status: "OPEN",
      expiresAt: { $gt: new Date() },
      [`votes.${userId}`]: { $exists: false },
    },
    { $set: { [`votes.${userId}`]: choice } },
    { returnDocument: "after" }
  );

  if (!updated) {
    const current = await c.ruleProposals.findOne({ _id: proposalId, leagueId });
    if (!current) return { ok: false, code: "NOT_FOUND", message: "Proposal not found." };
    if (current.status !== "OPEN") {
      return { ok: false, code: "CLOSED", message: `Proposal is already ${current.status}.` };
    }
    if (current.votes[userId]) {
      return { ok: false, code: "DOUBLE_VOTE", message: "You already voted on this proposal." };
    }
    return { ok: false, code: "EXPIRED", message: "Proposal has expired." };
  }

  const voteVals = Object.values(updated.votes);
  const yesCount = voteVals.filter((v) => v === "yes").length;
  const noCount = voteVals.filter((v) => v === "no").length;
  const neededYes = getNeededYes(updated.managerCount);
  const maxPossibleYes = updated.managerCount - noCount;

  if (yesCount >= neededYes) {
    let appliedVersion: number | undefined;
    await resolvePassedProposal(leagueId, proposalId, (v) => {
      appliedVersion = v;
      onApplied(v);
    });
    const finalDoc = await c.ruleProposals.findOne({ _id: proposalId });
    return {
      ok: true,
      code: "PASSED",
      message: "Majority reached! New scoring rules applied.",
      data: { proposal: finalDoc, appliedVersion },
    };
  }

  if (maxPossibleYes < neededYes) {
    const rej = await c.ruleProposals.findOneAndUpdate(
      { _id: proposalId, status: "OPEN" },
      { $set: { status: "REJECTED", resolvedAt: new Date() } },
      { returnDocument: "after" }
    );
    if (rej) {
      await logAudit({ leagueId, actorId: "system", action: "rules.proposal_rejected", targetId: proposalId });
      await notifyLeague(leagueId, {
        category: "rules",
        title: "Rule proposal rejected",
        body: "A majority yes vote is no longer possible.",
        link: `/leagues/${leagueId}/admin`,
      });
    }
    return {
      ok: true,
      code: "REJECTED",
      message: "Proposal rejected (majority impossible).",
      data: { proposal: rej ?? updated },
    };
  }

  return {
    ok: true,
    code: "OK",
    message: `Vote recorded (${yesCount}/${neededYes} yes needed).`,
    data: { proposal: updated },
  };
}

export async function withdrawRuleProposal(input: {
  leagueId: string;
  proposalId: string;
  userId: string;
  isAdmin: boolean;
}): Promise<ActionAck> {
  const c = cols();
  const proposal = await c.ruleProposals.findOne({ _id: input.proposalId, leagueId: input.leagueId });
  if (!proposal) return { ok: false, code: "NOT_FOUND", message: "Proposal not found." };
  if (proposal.status !== "OPEN") {
    return { ok: false, code: "CLOSED", message: `Proposal is already ${proposal.status}.` };
  }
  if (proposal.proposedBy !== input.userId && !input.isAdmin) {
    return { ok: false, code: "FORBIDDEN", message: "Only the proposer or admin can withdraw." };
  }
  await c.ruleProposals.updateOne(
    { _id: proposal._id, status: "OPEN" },
    { $set: { status: "WITHDRAWN", resolvedAt: new Date() } }
  );
  await logAudit({ leagueId: input.leagueId, actorId: input.userId, action: "rules.proposal_withdrawn", targetId: proposal._id });
  return { ok: true, code: "WITHDRAWN", message: "Proposal withdrawn." };
}
