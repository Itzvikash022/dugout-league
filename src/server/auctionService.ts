import { nanoid } from "nanoid";
import { cols, withTransaction } from "../lib/db";
import { canAffordBid, getNextValidBid, roundCr } from "../lib/auctionMath";
import { logger } from "../lib/logger";
import { logAudit, notifyLeague } from "./audit";
import type { ActionAck, AuctionSnapshot, LeagueDoc, LotDoc, MembershipDoc, PlayerDoc } from "../lib/types";

export interface AuctionEmitter {
  emitToLeague(leagueId: string, event: string, payload: unknown): void;
}

const noopEmitter: AuctionEmitter = {
  emitToLeague() {},
};

export class AuctionService {
  private emitter: AuctionEmitter = noopEmitter;
  private sweeperInterval: NodeJS.Timeout | null = null;
  private lotTimers = new Map<string, NodeJS.Timeout>();
  private interstitialTimers = new Map<string, NodeJS.Timeout>();
  private finalizingLots = new Set<string>();

  setEmitter(emitter: AuctionEmitter): void {
    this.emitter = emitter;
  }

  startSweeper(): void {
    if (this.sweeperInterval) return;
    this.sweeperInterval = setInterval(() => {
      this.sweepOverdueLots().catch((err) => {
        logger.error({ err }, "Auction sweeper error");
      });
    }, 500);
  }

  stopSweeper(): void {
    if (this.sweeperInterval) {
      clearInterval(this.sweeperInterval);
      this.sweeperInterval = null;
    }
    for (const t of this.lotTimers.values()) clearTimeout(t);
    this.lotTimers.clear();
    for (const t of this.interstitialTimers.values()) clearTimeout(t);
    this.interstitialTimers.clear();
  }

  private scheduleLotTimer(lotId: string, leagueId: string, endsAt: Date): void {
    const existing = this.lotTimers.get(lotId);
    if (existing) clearTimeout(existing);
    const delay = Math.max(0, endsAt.getTime() - Date.now()) + 30;
    const t = setTimeout(() => {
      this.lotTimers.delete(lotId);
      this.finalizeLot(leagueId, lotId).catch((err) => {
        logger.error({ err, leagueId, lotId }, "Scheduled finalize failed");
      });
    }, delay);
    this.lotTimers.set(lotId, t);
  }

  private clearLotTimer(lotId: string): void {
    const existing = this.lotTimers.get(lotId);
    if (existing) {
      clearTimeout(existing);
      this.lotTimers.delete(lotId);
    }
  }

  private scheduleNextLot(leagueId: string, round: 1 | 2, delayMs: number): void {
    const existing = this.interstitialTimers.get(leagueId);
    if (existing) clearTimeout(existing);
    const t = setTimeout(() => {
      this.interstitialTimers.delete(leagueId);
      this.promoteNextLot(leagueId, round).catch((err) => {
        logger.error({ err, leagueId, round }, "Promote next lot failed");
      });
    }, Math.max(0, delayMs));
    this.interstitialTimers.set(leagueId, t);
  }

  private async sweepOverdueLots(): Promise<void> {
    const now = new Date();
    const c = cols();
    const activeLeagues = await c.leagues
      .find({ status: { $in: ["ROUND1", "ROUND2"] }, paused: false })
      .project<{ _id: string }>({ _id: 1 })
      .toArray();
    if (activeLeagues.length === 0) return;

    const leagueIds = activeLeagues.map((l) => l._id);
    const overdueLots = await c.lots
      .find({ leagueId: { $in: leagueIds }, status: "LIVE", endsAt: { $lte: now } })
      .toArray();

    for (const lot of overdueLots) {
      await this.finalizeLot(lot.leagueId, lot._id);
    }
  }

  /** Boot recovery: finalize overdue LIVE lots, reschedule timers, auto-pause if downtime > 5s */
  async recoverOnBoot(): Promise<void> {
    const c = cols();
    const now = new Date();
    const leagues = await c.leagues.find({ status: { $in: ["ROUND1", "ROUND2"] } }).toArray();
    for (const league of leagues) {
      const liveLot = await c.lots.findOne({ leagueId: league._id, status: "LIVE" });
      const wasDownLong =
        league.lastHeartbeatAt && now.getTime() - league.lastHeartbeatAt.getTime() > 5000;

      if (liveLot && liveLot.endsAt && liveLot.endsAt.getTime() <= now.getTime()) {
        await this.finalizeLot(league._id, liveLot._id);
        if (wasDownLong && !league.paused) {
          await c.leagues.updateOne(
            { _id: league._id },
            { $set: { paused: true, pausedAt: now, updatedAt: now }, $inc: { version: 1 } }
          );
          await logAudit({
            leagueId: league._id,
            actorId: "system",
            action: "auction.auto_pause_recovery",
            details: { reason: "Server restarted after downtime" },
          });
        }
      } else if (liveLot && liveLot.endsAt) {
        if (wasDownLong && !league.paused) {
          await c.leagues.updateOne(
            { _id: league._id },
            { $set: { paused: true, pausedAt: now, updatedAt: now }, $inc: { version: 1 } }
          );
        } else if (!league.paused) {
          this.scheduleLotTimer(liveLot._id, league._id, liveLot.endsAt);
        }
      }
    }
  }

  private sortPlayersForRound(players: PlayerDoc[], league: LeagueDoc): PlayerDoc[] {
    const order = league.settings.franchiseOrder;
    const franchiseRank = (f: string) => {
      const idx = order.indexOf(f);
      return idx === -1 ? 999 : idx;
    };
    return [...players].sort((a, b) => {
      const fa = franchiseRank(a.franchise);
      const fb = franchiseRank(b.franchise);
      if (fa !== fb) return fa - fb;
      if (a.franchise !== b.franchise) return a.franchise.localeCompare(b.franchise);
      if (league.settings.playerOrder === "nameAsc") return a.name.localeCompare(b.name);
      if (b.basePrice !== a.basePrice) return b.basePrice - a.basePrice;
      return a.name.localeCompare(b.name);
    });
  }

  async startRound(leagueId: string, actorId: string): Promise<ActionAck> {
    const c = cols();
    const league = await c.leagues.findOne({ _id: leagueId });
    if (!league) return { ok: false, code: "ERROR", message: "League not found." };
    if (league.status !== "SETUP" && league.status !== "LOBBY") {
      return { ok: false, code: "INVALID_STATE", message: `Cannot start Round 1 from ${league.status}.` };
    }

    const players = await c.players.find({ leagueId, active: true }).toArray();
    if (players.length === 0) {
      return { ok: false, code: "NO_PLAYERS", message: "Import players before starting the auction." };
    }

    const sorted = this.sortPlayersForRound(players, league);
    const now = new Date();
    const lots: LotDoc[] = sorted.map((p, idx) => ({
      _id: nanoid(12),
      leagueId,
      playerId: p._id,
      round: 1,
      order: idx + 1,
      status: "QUEUED",
      currentBid: 0,
      currentBidderId: null,
      bidCount: 0,
      endsAt: null,
      finalPrice: null,
      winnerId: null,
      version: 1,
      updatedAt: now,
    }));

    await withTransaction(async (session) => {
      await c.lots.deleteMany({ leagueId, round: 1 }, { session });
      await c.lots.insertMany(lots, { session });
      await c.leagues.updateOne(
        { _id: leagueId },
        {
          $set: {
            status: "ROUND1",
            paused: false,
            pausedAt: null,
            lastHeartbeatAt: now,
            updatedAt: now,
          },
          $inc: { version: 1 },
        },
        { session }
      );
      await logAudit({ leagueId, actorId, action: "auction.start_round1", details: { lotCount: lots.length } }, session);
    });

    await this.promoteNextLot(leagueId, 1);
    await notifyLeague(leagueId, {
      category: "auction",
      title: "Auction Round 1 started",
      body: `${league.name} auction is now live!`,
      link: `/leagues/${leagueId}/auction`,
    });
    return { ok: true, code: "OK", message: "Round 1 started." };
  }

  async promoteNextLot(leagueId: string, round: 1 | 2): Promise<LotDoc | null> {
    const c = cols();
    const league = await c.leagues.findOne({ _id: leagueId });
    if (!league) return null;
    if (league.status !== (round === 1 ? "ROUND1" : "ROUND2")) return null;
    if (league.paused) return null;

    // Check if any manager still has open slots
    const eligibleManagers = await c.memberships
      .find({ leagueId, role: { $in: ["admin", "manager"] } })
      .toArray();
    const anyOpen = eligibleManagers.some((m) => m.squadCount < league.settings.maxSquad);
    if (!anyOpen) {
      await this.endRound(leagueId, "system");
      return null;
    }

    const existingLive = await c.lots.findOne({ leagueId, status: "LIVE" });
    if (existingLive) return existingLive;

    const nextQueued = await c.lots
      .find({ leagueId, round, status: "QUEUED" })
      .sort({ order: 1 })
      .limit(1)
      .next();

    if (!nextQueued) {
      await this.endRound(leagueId, "system");
      return null;
    }

    const now = new Date();
    const endsAt = new Date(now.getTime() + league.settings.bidTimerSeconds * 1000);

    const updated = await c.lots.findOneAndUpdate(
      { _id: nextQueued._id, status: "QUEUED" },
      { $set: { status: "LIVE", endsAt, updatedAt: now }, $inc: { version: 1 } },
      { returnDocument: "after" }
    );
    if (!updated) return null;

    this.scheduleLotTimer(updated._id, leagueId, endsAt);
    const snapshot = await this.getSnapshot(leagueId);
    this.emitter.emitToLeague(leagueId, "auction:lot", snapshot);
    return updated;
  }

  async placeBid(input: {
    leagueId: string;
    userId: string;
    lotId: string;
    amount: number;
    clientBidId: string;
    expectedCurrent?: number;
  }): Promise<ActionAck<{ lotId: string; amount: number; endsAt: string }>> {
    const c = cols();
    const { leagueId, userId, lotId, clientBidId } = input;
    const amount = roundCr(input.amount);

    try {
      const result = await withTransaction<ActionAck<{ lotId: string; amount: number; endsAt: string }>>(
        async (session) => {
          const league = await c.leagues.findOne({ _id: leagueId }, { session });
          if (!league) return { ok: false, code: "ERROR", message: "League not found." };
          if (league.status !== "ROUND1" && league.status !== "ROUND2") {
            return { ok: false, code: "NOT_LIVE", message: "Auction is not active." };
          }
          if (league.paused) {
            return { ok: false, code: "PAUSED", message: "Auction is paused." };
          }

          const membership = await c.memberships.findOne({ leagueId, userId }, { session });
          if (!membership || membership.role === "spectator") {
            return { ok: false, code: "NOT_ELIGIBLE", message: "Spectators cannot place bids." };
          }
          if (membership.squadCount >= league.settings.maxSquad) {
            return { ok: false, code: "NOT_ELIGIBLE", message: "Your squad is already full." };
          }

          const lot = await c.lots.findOne({ _id: lotId, leagueId }, { session });
          if (!lot || lot.status !== "LIVE") {
            return { ok: false, code: "NOT_LIVE", message: "This lot is no longer live." };
          }

          const now = new Date();
          if (!lot.endsAt || now.getTime() >= lot.endsAt.getTime()) {
            return { ok: false, code: "TOO_LATE", message: "Bidding window has closed." };
          }

          // Idempotency check
          const existingBid = await c.bids.findOne({ lotId, clientBidId }, { session });
          if (existingBid) {
            return {
              ok: true,
              code: "DUPLICATE",
              message: "Bid already recorded.",
              data: { lotId, amount: existingBid.amount, endsAt: lot.endsAt.toISOString() },
            };
          }

          if (lot.currentBidderId === userId) {
            return { ok: false, code: "NOT_ELIGIBLE", message: "You are already the highest bidder." };
          }

          if (input.expectedCurrent !== undefined && roundCr(input.expectedCurrent) !== roundCr(lot.currentBid)) {
            return { ok: false, code: "OUTBID", message: "Someone placed a higher bid first." };
          }

          const player = await c.players.findOne({ _id: lot.playerId }, { session });
          const basePrice = player?.basePrice ?? league.settings.defaultBasePrice;
          const nextValid = getNextValidBid(lot.currentBid, lot.bidCount, basePrice, league.settings.bidLadder);

          if (league.settings.allowJumpBids) {
            if (amount < nextValid) {
              return {
                ok: false,
                code: "INVALID_AMOUNT",
                message: `Minimum bid is ${nextValid.toFixed(2)} Cr.`,
              };
            }
          } else if (Math.abs(amount - nextValid) > 0.001) {
            return {
              ok: false,
              code: "INVALID_AMOUNT",
              message: `Next valid bid is ${nextValid.toFixed(2)} Cr.`,
            };
          }

          if (!canAffordBid(amount, membership.budgetRemaining, membership.squadCount, league.settings)) {
            return {
              ok: false,
              code: "BUDGET",
              message: "Insufficient reserve-safe budget for minimum squad.",
            };
          }

          const resetMs = league.settings.bidResetSeconds * 1000;
          const newEndsAt = new Date(Math.max(lot.endsAt.getTime(), now.getTime() + resetMs));

          const casLot = await c.lots.findOneAndUpdate(
            {
              _id: lotId,
              leagueId,
              status: "LIVE",
              currentBid: lot.currentBid,
              version: lot.version,
              endsAt: { $gt: now },
            },
            {
              $set: {
                currentBid: amount,
                currentBidderId: userId,
                endsAt: newEndsAt,
                updatedAt: now,
              },
              $inc: { bidCount: 1, version: 1 },
            },
            { session, returnDocument: "after" }
          );

          if (!casLot) {
            return { ok: false, code: "OUTBID", message: "Outbid! Refreshing latest price." };
          }

          await c.bids.insertOne(
            {
              _id: nanoid(12),
              leagueId,
              lotId,
              userId,
              amount,
              at: now,
              clientBidId,
            },
            { session }
          );

          await c.leagues.updateOne(
            { _id: leagueId },
            { $set: { lastHeartbeatAt: now }, $inc: { version: 1 } },
            { session }
          );

          return {
            ok: true,
            code: "OK",
            message: `Bid placed: ${amount.toFixed(2)} Cr`,
            data: { lotId, amount, endsAt: newEndsAt.toISOString() },
          };
        }
      );

      if (result.ok && result.data) {
        this.scheduleLotTimer(lotId, leagueId, new Date(result.data.endsAt));
        const snapshot = await this.getSnapshot(leagueId);
        this.emitter.emitToLeague(leagueId, "auction:bid", snapshot);
      }
      return result;
    } catch (err: unknown) {
      const code = (err as { code?: number })?.code;
      // WriteConflict / duplicate key under high concurrency => treat as OUTBID
      if (code === 112 || code === 11000) {
        return { ok: false, code: "OUTBID", message: "Outbid! Another bid landed simultaneously." };
      }
      logger.error({ err, leagueId, lotId }, "placeBid transaction error");
      return { ok: false, code: "ERROR", message: "Could not place bid. Try again." };
    }
  }

  async finalizeLot(leagueId: string, lotId: string): Promise<ActionAck> {
    if (this.finalizingLots.has(lotId)) {
      return { ok: true, code: "NOOP", message: "Already finalizing." };
    }
    this.finalizingLots.add(lotId);
    this.clearLotTimer(lotId);

    try {
      const c = cols();
      let roundCompleted: 1 | 2 | null = null;
      let interstitialMs = 3000;
      let soldPayload: { playerId: string; winnerId: string | null; finalPrice: number | null; status: "SOLD" | "UNSOLD" } | null = null;

      await withTransaction(async (session) => {
        const league = await c.leagues.findOne({ _id: leagueId }, { session });
        if (!league) return;
        interstitialMs = league.settings.interstitialSeconds * 1000;
        if (league.paused) return;

        const lot = await c.lots.findOne({ _id: lotId, leagueId, status: "LIVE" }, { session });
        if (!lot) return; // Idempotent no-op if already finalized

        const now = new Date();
        const isSold = lot.bidCount > 0 && lot.currentBidderId !== null;
        const targetStatus = isSold ? "SOLD" : "UNSOLD";

        const updatedLot = await c.lots.findOneAndUpdate(
          { _id: lotId, status: "LIVE", version: lot.version },
          {
            $set: {
              status: targetStatus,
              finalPrice: isSold ? lot.currentBid : null,
              winnerId: isSold ? lot.currentBidderId : null,
              endsAt: null,
              updatedAt: now,
            },
            $inc: { version: 1 },
          },
          { session, returnDocument: "after" }
        );
        if (!updatedLot) return;

        if (isSold && lot.currentBidderId) {
          const winner = await c.memberships.findOne({ leagueId, userId: lot.currentBidderId }, { session });
          if (winner) {
            const newBudget = roundCr(winner.budgetRemaining - lot.currentBid);
            const newCount = winner.squadCount + 1;
            await c.memberships.updateOne(
              { _id: winner._id },
              {
                $set: {
                  budgetRemaining: Math.max(0, newBudget),
                  squadCount: newCount,
                },
              },
              { session }
            );
            await c.squadPlayers.insertOne(
              {
                _id: nanoid(12),
                leagueId,
                userId: lot.currentBidderId,
                playerId: lot.playerId,
                price: lot.currentBid,
                round: lot.round,
                acquiredAt: now,
              },
              { session }
            );
          }

          await c.leagues.updateOne(
            { _id: leagueId },
            {
              $set: {
                lastSoldLotId: lot._id,
                lastSoldAt: now,
                lastHeartbeatAt: now,
                updatedAt: now,
              },
              $inc: { version: 1 },
            },
            { session }
          );
        } else {
          await c.leagues.updateOne(
            { _id: leagueId },
            { $set: { lastHeartbeatAt: now, updatedAt: now }, $inc: { version: 1 } },
            { session }
          );
        }

        roundCompleted = lot.round;
        soldPayload = {
          playerId: lot.playerId,
          winnerId: isSold ? lot.currentBidderId : null,
          finalPrice: isSold ? lot.currentBid : null,
          status: targetStatus,
        };
      });

      if (soldPayload && roundCompleted) {
        const snapshot = await this.getSnapshot(leagueId);
        const eventName = (soldPayload as { status: string }).status === "SOLD" ? "auction:sold" : "auction:unsold";
        this.emitter.emitToLeague(leagueId, eventName, snapshot);
        this.scheduleNextLot(leagueId, roundCompleted, interstitialMs);
      }

      return { ok: true, code: "OK", message: "Lot finalized." };
    } finally {
      this.finalizingLots.delete(lotId);
    }
  }

  private getEligibleManagers(members: MembershipDoc[], maxSquad: number): MembershipDoc[] {
    return members.filter((m) => m.role !== "spectator" && m.squadCount < maxSquad);
  }

  async proposeOrCastSkipVote(
    leagueId: string,
    userId: string,
    lotId: string,
    choice: "yes" | "no" = "yes"
  ): Promise<ActionAck> {
    const c = cols();
    const league = await c.leagues.findOne({ _id: leagueId });
    if (!league) return { ok: false, code: "ERROR", message: "League not found." };
    const lot = await c.lots.findOne({ _id: lotId, leagueId, status: "LIVE" });
    if (!lot) return { ok: false, code: "NOT_LIVE", message: "No live lot to skip." };
    if (lot.bidCount > 0) {
      return { ok: false, code: "NOT_ELIGIBLE", message: "Skip vote is only allowed before the first bid." };
    }

    const members = await c.memberships.find({ leagueId }).toArray();
    const eligible = this.getEligibleManagers(members, league.settings.maxSquad);
    if (!eligible.some((m) => m.userId === userId)) {
      return { ok: false, code: "NOT_ELIGIBLE", message: "You are not eligible to vote." };
    }

    await c.votes.updateOne(
      { type: "skip", subjectId: lotId, userId },
      { $set: { leagueId, choice, at: new Date() } },
      { upsert: true }
    );

    const votes = await c.votes.find({ type: "skip", subjectId: lotId }).toArray();
    const yesCount = votes.filter((v) => v.choice === "yes").length;
    const needed =
      league.settings.skipVoteThreshold === "unanimous"
        ? eligible.length
        : Math.floor(eligible.length / 2) + 1;

    if (yesCount >= needed && eligible.length > 0) {
      this.clearLotTimer(lotId);
      const skipped = await c.lots.findOneAndUpdate(
        { _id: lotId, status: "LIVE", bidCount: 0 },
        { $set: { status: "SKIPPED", endsAt: null, updatedAt: new Date() }, $inc: { version: 1 } },
        { returnDocument: "after" }
      );
      if (skipped) {
        const snapshot = await this.getSnapshot(leagueId);
        this.emitter.emitToLeague(leagueId, "auction:unsold", snapshot);
        this.scheduleNextLot(leagueId, lot.round, league.settings.interstitialSeconds * 1000);
        return { ok: true, code: "SKIPPED", message: "Skip vote passed! Player moved to Unsold list." };
      }
    }

    const snapshot = await this.getSnapshot(leagueId);
    this.emitter.emitToLeague(leagueId, "auction:skipVote", snapshot);
    return { ok: true, code: "OK", message: `Skip vote recorded (${yesCount}/${needed}).` };
  }

  async openEndVote(leagueId: string, userId: string): Promise<ActionAck> {
    const c = cols();
    const league = await c.leagues.findOne({ _id: leagueId });
    if (!league) return { ok: false, code: "ERROR", message: "League not found." };
    if (!["ROUND1", "UNSOLD_REVIEW", "ROUND2"].includes(league.status)) {
      return { ok: false, code: "INVALID_STATE", message: "End auction vote is not available now." };
    }
    const members = await c.memberships.find({ leagueId }).toArray();
    const eligible = this.getEligibleManagers(members, league.settings.maxSquad);
    if (!eligible.some((m) => m.userId === userId)) {
      return { ok: false, code: "NOT_ELIGIBLE", message: "Only eligible managers can open the end vote." };
    }

    const subjectId = league.endVoteOpen && league.endVoteSubjectId ? league.endVoteSubjectId : nanoid(12);
    await c.leagues.updateOne(
      { _id: leagueId },
      {
        $set: { endVoteOpen: true, endVoteOpenedBy: userId, endVoteSubjectId: subjectId, updatedAt: new Date() },
        $inc: { version: 1 },
      }
    );
    await c.votes.updateOne(
      { type: "end", subjectId, userId },
      { $set: { leagueId, choice: "yes", at: new Date() } },
      { upsert: true }
    );

    const check = await this.evaluateEndVote(leagueId, subjectId, eligible.length);
    if (check.closed) {
      return { ok: true, code: "CLOSED", message: "Unanimous vote passed! Auction permanently closed." };
    }

    await notifyLeague(
      leagueId,
      {
        category: "auction",
        title: "End Auction vote opened",
        body: "All eligible managers must vote yes to permanently close the auction.",
        link: `/leagues/${leagueId}/auction`,
      },
      userId
    );
    const snapshot = await this.getSnapshot(leagueId);
    this.emitter.emitToLeague(leagueId, "auction:state", snapshot);
    return { ok: true, code: "OK", message: "End Auction vote opened." };
  }

  async castEndVote(leagueId: string, userId: string, choice: "yes" | "no"): Promise<ActionAck> {
    const c = cols();
    const league = await c.leagues.findOne({ _id: leagueId });
    if (!league || !league.endVoteOpen || !league.endVoteSubjectId) {
      return { ok: false, code: "INVALID_STATE", message: "No open End Auction vote." };
    }
    const members = await c.memberships.find({ leagueId }).toArray();
    const eligible = this.getEligibleManagers(members, league.settings.maxSquad);
    if (!eligible.some((m) => m.userId === userId)) {
      return { ok: false, code: "NOT_ELIGIBLE", message: "You are not eligible to vote." };
    }

    const subjectId = league.endVoteSubjectId;
    await c.votes.updateOne(
      { type: "end", subjectId, userId },
      { $set: { leagueId, choice, at: new Date() } },
      { upsert: true }
    );

    if (choice === "no") {
      await c.leagues.updateOne(
        { _id: leagueId },
        { $set: { endVoteOpen: false, endVoteOpenedBy: null, endVoteSubjectId: null, updatedAt: new Date() }, $inc: { version: 1 } }
      );
      const snapshot = await this.getSnapshot(leagueId);
      this.emitter.emitToLeague(leagueId, "auction:state", snapshot);
      return { ok: true, code: "REJECTED", message: "End Auction vote declined. Auction continues." };
    }

    const check = await this.evaluateEndVote(leagueId, subjectId, eligible.length);
    if (check.closed) {
      return { ok: true, code: "CLOSED", message: "Unanimous vote passed! Auction permanently closed." };
    }

    const snapshot = await this.getSnapshot(leagueId);
    this.emitter.emitToLeague(leagueId, "auction:state", snapshot);
    return { ok: true, code: "OK", message: `Vote recorded (${check.yesCount}/${eligible.length}).` };
  }

  private async evaluateEndVote(leagueId: string, subjectId: string, eligibleCount: number) {
    const c = cols();
    const votes = await c.votes.find({ type: "end", subjectId }).toArray();
    const yesCount = votes.filter((v) => v.choice === "yes").length;
    if (eligibleCount > 0 && yesCount >= eligibleCount) {
      const liveLot = await c.lots.findOne({ leagueId, status: "LIVE" });
      if (liveLot) {
        this.clearLotTimer(liveLot._id);
        await c.lots.updateOne(
          { _id: liveLot._id },
          { $set: { status: "UNSOLD", endsAt: null, updatedAt: new Date() } }
        );
      }
      await c.leagues.updateOne(
        { _id: leagueId },
        {
          $set: {
            status: "AUCTION_CLOSED",
            paused: false,
            endVoteOpen: false,
            updatedAt: new Date(),
          },
          $inc: { version: 1 },
        }
      );
      await logAudit({ leagueId, actorId: "system", action: "auction.end_vote_passed", details: { yesCount } });
      const snapshot = await this.getSnapshot(leagueId);
      this.emitter.emitToLeague(leagueId, "auction:state", snapshot);
      return { closed: true, yesCount };
    }
    return { closed: false, yesCount };
  }

  async pause(leagueId: string, actorId: string): Promise<ActionAck> {
    const c = cols();
    const league = await c.leagues.findOne({ _id: leagueId });
    if (!league) return { ok: false, code: "ERROR", message: "League not found." };
    if (league.paused) return { ok: true, code: "NOOP", message: "Already paused." };

    const now = new Date();
    const liveLot = await c.lots.findOne({ leagueId, status: "LIVE" });
    if (liveLot) this.clearLotTimer(liveLot._id);

    await c.leagues.updateOne(
      { _id: leagueId },
      { $set: { paused: true, pausedAt: now, updatedAt: now }, $inc: { version: 1 } }
    );
    await logAudit({ leagueId, actorId, action: "auction.pause" });

    const snapshot = await this.getSnapshot(leagueId);
    this.emitter.emitToLeague(leagueId, "auction:state", snapshot);
    return { ok: true, code: "OK", message: "Auction paused." };
  }

  async resume(leagueId: string, actorId: string): Promise<ActionAck> {
    const c = cols();
    const league = await c.leagues.findOne({ _id: leagueId });
    if (!league) return { ok: false, code: "ERROR", message: "League not found." };
    if (!league.paused) return { ok: true, code: "NOOP", message: "Already running." };

    const now = new Date();
    const pausedMs = league.pausedAt ? Math.max(0, now.getTime() - league.pausedAt.getTime()) : 0;

    await c.leagues.updateOne(
      { _id: leagueId },
      { $set: { paused: false, pausedAt: null, lastHeartbeatAt: now, updatedAt: now }, $inc: { version: 1 } }
    );

    const liveLot = await c.lots.findOne({ leagueId, status: "LIVE" });
    if (liveLot && liveLot.endsAt) {
      const newEndsAt = new Date(liveLot.endsAt.getTime() + pausedMs);
      await c.lots.updateOne(
        { _id: liveLot._id },
        { $set: { endsAt: newEndsAt, updatedAt: now }, $inc: { version: 1 } }
      );
      this.scheduleLotTimer(liveLot._id, leagueId, newEndsAt);
    } else if (league.status === "ROUND1" || league.status === "ROUND2") {
      await this.promoteNextLot(leagueId, league.status === "ROUND1" ? 1 : 2);
    }

    await logAudit({ leagueId, actorId, action: "auction.resume", details: { pausedMs } });
    const snapshot = await this.getSnapshot(leagueId);
    this.emitter.emitToLeague(leagueId, "auction:state", snapshot);
    return { ok: true, code: "OK", message: "Auction resumed." };
  }

  async extendTimer(leagueId: string, actorId: string, extraSeconds = 10): Promise<ActionAck> {
    const c = cols();
    const liveLot = await c.lots.findOne({ leagueId, status: "LIVE" });
    if (!liveLot || !liveLot.endsAt) {
      return { ok: false, code: "NOT_LIVE", message: "No live lot." };
    }
    const newEndsAt = new Date(liveLot.endsAt.getTime() + extraSeconds * 1000);
    await c.lots.updateOne(
      { _id: liveLot._id },
      { $set: { endsAt: newEndsAt, updatedAt: new Date() }, $inc: { version: 1 } }
    );
    this.scheduleLotTimer(liveLot._id, leagueId, newEndsAt);
    await logAudit({ leagueId, actorId, action: "auction.extend_timer", details: { lotId: liveLot._id, extraSeconds } });
    const snapshot = await this.getSnapshot(leagueId);
    this.emitter.emitToLeague(leagueId, "auction:state", snapshot);
    return { ok: true, code: "OK", message: `Timer extended by ${extraSeconds}s.` };
  }

  async undoLastSale(leagueId: string, actorId: string): Promise<ActionAck> {
    const c = cols();
    const league = await c.leagues.findOne({ _id: leagueId });
    if (!league || !league.lastSoldLotId || !league.lastSoldAt) {
      return { ok: false, code: "INVALID_STATE", message: "No recent sale to undo." };
    }
    const windowMs = (league.settings.undoWindowSeconds ?? 10) * 1000;
    if (Date.now() - league.lastSoldAt.getTime() > windowMs) {
      return { ok: false, code: "TOO_LATE", message: `Undo window (${league.settings.undoWindowSeconds}s) expired.` };
    }

    const soldLotId = league.lastSoldLotId;
    const existingTimer = this.interstitialTimers.get(leagueId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      this.interstitialTimers.delete(leagueId);
    }

    const result = await withTransaction<ActionAck>(async (session) => {
      const lot = await c.lots.findOne({ _id: soldLotId, leagueId, status: "SOLD" }, { session });
      if (!lot || !lot.winnerId || lot.finalPrice === null) {
        return { ok: false, code: "INVALID_STATE", message: "Lot is not eligible for undo." };
      }

      // If another lot already went LIVE, move it back to QUEUED
      const currentLive = await c.lots.findOne({ leagueId, status: "LIVE" }, { session });
      if (currentLive) {
        this.clearLotTimer(currentLive._id);
        await c.lots.updateOne(
          { _id: currentLive._id },
          { $set: { status: "QUEUED", endsAt: null, updatedAt: new Date() }, $inc: { version: 1 } },
          { session }
        );
      }

      // Refund winner and remove squadPlayer
      await c.squadPlayers.deleteOne({ leagueId, playerId: lot.playerId }, { session });
      const winner = await c.memberships.findOne({ leagueId, userId: lot.winnerId }, { session });
      if (winner) {
        await c.memberships.updateOne(
          { _id: winner._id },
          {
            $set: {
              budgetRemaining: roundCr(winner.budgetRemaining + lot.finalPrice),
              squadCount: Math.max(0, winner.squadCount - 1),
            },
          },
          { session }
        );
      }

      // Re-open the undone lot as LIVE with fresh timer
      const now = new Date();
      const newEndsAt = new Date(now.getTime() + league.settings.bidTimerSeconds * 1000);
      await c.lots.updateOne(
        { _id: lot._id },
        {
          $set: {
            status: "LIVE",
            currentBid: 0,
            currentBidderId: null,
            bidCount: 0,
            finalPrice: null,
            winnerId: null,
            endsAt: newEndsAt,
            updatedAt: now,
          },
          $inc: { version: 1 },
        },
        { session }
      );
      await c.bids.deleteMany({ lotId: lot._id }, { session });
      await c.leagues.updateOne(
        { _id: leagueId },
        { $set: { lastSoldLotId: null, lastSoldAt: null, updatedAt: now }, $inc: { version: 1 } },
        { session }
      );
      await logAudit(
        {
          leagueId,
          actorId,
          action: "auction.undo_last_sale",
          targetId: lot._id,
          details: { refundedUserId: lot.winnerId, refundedAmount: lot.finalPrice },
        },
        session
      );
      this.scheduleLotTimer(lot._id, leagueId, newEndsAt);
      return { ok: true, code: "OK", message: "Last sale undone. Player is live again." };
    });

    if (result.ok) {
      const snapshot = await this.getSnapshot(leagueId);
      this.emitter.emitToLeague(leagueId, "auction:lot", snapshot);
    }
    return result;
  }

  async endRound(leagueId: string, actorId: string): Promise<ActionAck> {
    const c = cols();
    const league = await c.leagues.findOne({ _id: leagueId });
    if (!league) return { ok: false, code: "ERROR", message: "League not found." };

    const existingTimer = this.interstitialTimers.get(leagueId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      this.interstitialTimers.delete(leagueId);
    }

    const liveLot = await c.lots.findOne({ leagueId, status: "LIVE" });
    if (liveLot) {
      this.clearLotTimer(liveLot._id);
      await c.lots.updateOne(
        { _id: liveLot._id },
        { $set: { status: "UNSOLD", endsAt: null, updatedAt: new Date() }, $inc: { version: 1 } }
      );
    }

    if (league.status === "ROUND1") {
      await c.lots.updateMany(
        { leagueId, round: 1, status: "QUEUED" },
        { $set: { status: "UNSOLD", updatedAt: new Date() } }
      );
      await c.leagues.updateOne(
        { _id: leagueId },
        { $set: { status: "UNSOLD_REVIEW", paused: false, updatedAt: new Date() }, $inc: { version: 1 } }
      );
      await logAudit({ leagueId, actorId, action: "auction.end_round1" });
      await notifyLeague(leagueId, {
        category: "auction",
        title: "Round 1 complete — nominate unsold players",
        body: "Review the unsold list and nominate players for Round 2.",
        link: `/leagues/${leagueId}/unsold`,
      });
    } else if (league.status === "ROUND2") {
      await c.lots.updateMany(
        { leagueId, round: 2, status: "QUEUED" },
        { $set: { status: "UNSOLD", updatedAt: new Date() } }
      );
      await c.leagues.updateOne(
        { _id: leagueId },
        { $set: { status: "AUCTION_CLOSED", paused: false, updatedAt: new Date() }, $inc: { version: 1 } }
      );
      await logAudit({ leagueId, actorId, action: "auction.closed_after_round2" });
      await notifyLeague(leagueId, {
        category: "auction",
        title: "Auction closed! Pick your Main 11",
        body: "Round 2 is finished. Lock your Main 11 for 2x points before match 1.",
        link: `/leagues/${leagueId}/squad`,
      });
    }

    const snapshot = await this.getSnapshot(leagueId);
    this.emitter.emitToLeague(leagueId, "auction:state", snapshot);
    return { ok: true, code: "OK", message: "Round ended." };
  }

  async nominate(leagueId: string, userId: string, playerId: string): Promise<ActionAck> {
    const c = cols();
    const league = await c.leagues.findOne({ _id: leagueId });
    if (!league || league.status !== "UNSOLD_REVIEW") {
      return { ok: false, code: "INVALID_STATE", message: "Nominations are only open during Unsold Review." };
    }
    const member = await c.memberships.findOne({ leagueId, userId });
    if (!member || member.role === "spectator" || member.squadCount >= league.settings.maxSquad) {
      return { ok: false, code: "NOT_ELIGIBLE", message: "You have no open squad slots to nominate." };
    }

    const unsoldLot = await c.lots.findOne({
      leagueId,
      playerId,
      round: 1,
      status: { $in: ["UNSOLD", "SKIPPED"] },
    });
    if (!unsoldLot) {
      return { ok: false, code: "INVALID_PLAYER", message: "Only unsold or skipped Round 1 players can be nominated." };
    }

    const existing = await c.nominations.findOne({ leagueId, playerId });
    if (existing) {
      return { ok: true, code: "DUPLICATE", message: "Player is already in the Round 2 queue." };
    }

    const myCount = await c.nominations.countDocuments({ leagueId, nominatedBy: userId });
    if (myCount >= league.settings.nominationLimit) {
      return {
        ok: false,
        code: "LIMIT",
        message: `You reached your nomination limit (${league.settings.nominationLimit}).`,
      };
    }

    await c.nominations.insertOne({
      _id: nanoid(12),
      leagueId,
      playerId,
      nominatedBy: userId,
      at: new Date(),
    });
    this.emitter.emitToLeague(leagueId, "auction:state", await this.getSnapshot(leagueId));
    return { ok: true, code: "OK", message: "Player nominated for Round 2." };
  }

  async unnominate(leagueId: string, userId: string, playerId: string): Promise<ActionAck> {
    const c = cols();
    const league = await c.leagues.findOne({ _id: leagueId });
    if (!league || league.status !== "UNSOLD_REVIEW") {
      return { ok: false, code: "INVALID_STATE", message: "Nominations are closed." };
    }
    const member = await c.memberships.findOne({ leagueId, userId });
    const filter = member?.role === "admin" ? { leagueId, playerId } : { leagueId, playerId, nominatedBy: userId };
    await c.nominations.deleteOne(filter);
    this.emitter.emitToLeague(leagueId, "auction:state", await this.getSnapshot(leagueId));
    return { ok: true, code: "OK", message: "Nomination removed." };
  }

  async startRound2(leagueId: string, actorId: string): Promise<ActionAck> {
    const c = cols();
    const league = await c.leagues.findOne({ _id: leagueId });
    if (!league) return { ok: false, code: "ERROR", message: "League not found." };
    if (league.status !== "UNSOLD_REVIEW") {
      return { ok: false, code: "INVALID_STATE", message: `Cannot start Round 2 from ${league.status}.` };
    }

    const nominations = await c.nominations.find({ leagueId }).toArray();
    if (nominations.length === 0) {
      await c.leagues.updateOne(
        { _id: leagueId },
        { $set: { status: "AUCTION_CLOSED", updatedAt: new Date() }, $inc: { version: 1 } }
      );
      await logAudit({ leagueId, actorId, action: "auction.round2_skipped_empty" });
      this.emitter.emitToLeague(leagueId, "auction:state", await this.getSnapshot(leagueId));
      return { ok: true, code: "CLOSED", message: "Queue is empty. Round 2 skipped and auction closed." };
    }

    const playerIds = nominations.map((n) => n.playerId);
    const players = await c.players.find({ leagueId, _id: { $in: playerIds } }).toArray();
    const order = league.settings.franchiseOrder;
    const nomTime = new Map(nominations.map((n) => [n.playerId, n.at.getTime()]));
    players.sort((a, b) => {
      const fa = order.indexOf(a.franchise);
      const fb = order.indexOf(b.franchise);
      const ra = fa === -1 ? 999 : fa;
      const rb = fb === -1 ? 999 : fb;
      if (ra !== rb) return ra - rb;
      return (nomTime.get(a._id) ?? 0) - (nomTime.get(b._id) ?? 0);
    });

    const now = new Date();
    const lots: LotDoc[] = players.map((p, idx) => ({
      _id: nanoid(12),
      leagueId,
      playerId: p._id,
      round: 2,
      order: idx + 1,
      status: "QUEUED",
      currentBid: 0,
      currentBidderId: null,
      bidCount: 0,
      endsAt: null,
      finalPrice: null,
      winnerId: null,
      version: 1,
      updatedAt: now,
    }));

    await withTransaction(async (session) => {
      await c.lots.insertMany(lots, { session });
      await c.leagues.updateOne(
        { _id: leagueId },
        { $set: { status: "ROUND2", paused: false, lastHeartbeatAt: now, updatedAt: now }, $inc: { version: 1 } },
        { session }
      );
      await logAudit({ leagueId, actorId, action: "auction.start_round2", details: { lotCount: lots.length } }, session);
    });

    await this.promoteNextLot(leagueId, 2);
    return { ok: true, code: "OK", message: `Round 2 started with ${lots.length} players.` };
  }

  async getSnapshot(leagueId: string, viewerUserId?: string): Promise<AuctionSnapshot> {
    const c = cols();
    const league = await c.leagues.findOne({ _id: leagueId });
    if (!league) throw new Error("League not found");

    const activeRound: 1 | 2 = league.status === "ROUND2" ? 2 : 1;
    const [members, users, roundLots, players, liveLot] = await Promise.all([
      c.memberships.find({ leagueId }).toArray(),
      c.users.find({}).toArray(),
      c.lots.find({ leagueId, round: activeRound }).sort({ order: 1 }).toArray(),
      c.players.find({ leagueId }).toArray(),
      c.lots.findOne({ leagueId, status: "LIVE" }),
    ]);

    const userMap = new Map(users.map((u) => [u._id, u]));
    const playerMap = new Map(players.map((p) => [p._id, p]));
    const memberByUser = new Map(members.map((m) => [m.userId, m]));

    const recentBidsRaw = liveLot
      ? await c.bids.find({ lotId: liveLot._id }).sort({ at: -1 }).limit(20).toArray()
      : [];
    const recentBids = recentBidsRaw.map((b) => ({
      ...b,
      teamName: memberByUser.get(b.userId)?.teamName ?? "Manager",
    }));

    const eligible = this.getEligibleManagers(members, league.settings.maxSquad);
    const skipVotes = liveLot ? await c.votes.find({ type: "skip", subjectId: liveLot._id }).toArray() : [];
    const endVotes =
      league.endVoteOpen && league.endVoteSubjectId
        ? await c.votes.find({ type: "end", subjectId: league.endVoteSubjectId }).toArray()
        : [];

    const skipNeeded =
      league.settings.skipVoteThreshold === "unanimous"
        ? eligible.length
        : Math.floor(eligible.length / 2) + 1;

    const completedInRound = roundLots.filter((l) => ["SOLD", "UNSOLD", "SKIPPED"].includes(l.status)).length;
    const currentPlayer = liveLot ? playerMap.get(liveLot.playerId) ?? null : null;
    const upcomingLots = roundLots
      .filter((l) => l.status === "QUEUED")
      .slice(0, 6)
      .map((l) => ({ _id: l._id, order: l.order, player: playerMap.get(l.playerId) ?? null }));

    const recentActivity = roundLots
      .filter((l) => ["SOLD", "UNSOLD", "SKIPPED"].includes(l.status))
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
      .slice(0, 12)
      .map((l) => {
        const p = playerMap.get(l.playerId);
        return {
          _id: l._id,
          status: l.status,
          playerName: p?.name ?? "Unknown",
          franchise: p?.franchise ?? "",
          winnerTeam: l.winnerId ? memberByUser.get(l.winnerId)?.teamName : undefined,
          finalPrice: l.finalPrice,
          round: l.round,
          updatedAt: l.updatedAt.toISOString(),
        };
      });

    const franchise = currentPlayer?.franchise ?? null;
    const fIdx = franchise ? league.settings.franchiseOrder.indexOf(franchise) : -1;

    return {
      serverNow: new Date().toISOString(),
      league: {
        _id: league._id,
        name: league.name,
        code: league.code,
        status: league.status,
        paused: league.paused,
        version: league.version,
        endVoteOpen: Boolean(league.endVoteOpen),
        endVoteSubjectId: league.endVoteSubjectId ?? null,
        lastSoldLotId: league.lastSoldLotId ?? null,
        lastSoldAt: league.lastSoldAt ? league.lastSoldAt.toISOString() : null,
        settings: league.settings,
      },
      currentLot: liveLot ? { ...liveLot, player: currentPlayer } : null,
      recentBids,
      skipVote: {
        active: skipVotes.length > 0,
        yesCount: skipVotes.filter((v) => v.choice === "yes").length,
        noCount: skipVotes.filter((v) => v.choice === "no").length,
        needed: Math.max(1, skipNeeded),
        userChoice: viewerUserId ? skipVotes.find((v) => v.userId === viewerUserId)?.choice ?? null : null,
      },
      endVote: {
        active: Boolean(league.endVoteOpen),
        yesCount: endVotes.filter((v) => v.choice === "yes").length,
        noCount: endVotes.filter((v) => v.choice === "no").length,
        needed: Math.max(1, eligible.length),
        userChoice: viewerUserId ? endVotes.find((v) => v.userId === viewerUserId)?.choice ?? null : null,
      },
      members: members.map((m) => ({
        userId: m.userId,
        name: userMap.get(m.userId)?.name ?? "Manager",
        teamName: m.teamName,
        teamColor: m.teamColor,
        role: m.role,
        budgetRemaining: m.budgetRemaining,
        squadCount: m.squadCount,
        ready: m.ready,
        isSpectator: m.role === "spectator" || m.squadCount >= league.settings.maxSquad,
      })),
      progress: {
        franchise,
        franchiseIndex: fIdx === -1 ? 0 : fIdx + 1,
        totalFranchises: league.settings.franchiseOrder.length,
        completedInRound,
        totalInRound: roundLots.length,
        remainingInRound: Math.max(0, roundLots.length - completedInRound),
      },
      upcomingLots,
      recentActivity,
    };
  }
}

export const auctionService = new AuctionService();
