import { performance } from "perf_hooks";
import { nanoid } from "nanoid";
import type { AnyBulkWriteOperation } from "mongodb";
import { cols, withTransaction } from "../lib/db";
import { canAffordBid, getNextValidBid, roundCr } from "../lib/auctionMath";
import { logger } from "../lib/logger";
import { logAudit, notifyLeague } from "./audit";
import { recordBidLatency } from "./perf";
import type {
  ActionAck,
  AuctionBidDelta,
  AuctionSnapshot,
  AuctionSoldDelta,
  BidDoc,
  LeagueDoc,
  LeagueSettings,
  LeagueStatus,
  LotDoc,
  MemberRole,
  MembershipDoc,
  PlayerDoc,
} from "../lib/types";

export interface AuctionEmitter {
  emitToLeague(leagueId: string, event: string, payload: unknown): void;
}

const noopEmitter: AuctionEmitter = {
  emitToLeague() {},
};

const WRITE_BEHIND_FLUSH_MS = Number(process.env.BID_FLUSH_MS ?? 200);
const MAX_RECENT_BIDS = 20;
const MAX_RECENT_ACTIVITY = 12;

interface LiveMemberState {
  _id: string;
  userId: string;
  name: string;
  teamName: string;
  teamColor: string;
  role: MemberRole;
  budgetRemaining: number;
  squadCount: number;
  ready: boolean;
}

interface LiveLotUpdate {
  lotId: string;
  currentBid: number;
  currentBidderId: string | null;
  bidCount: number;
  endsAt: Date | null;
  version: number;
  updatedAt: Date;
}

export interface LiveAuctionState {
  leagueId: string;
  name: string;
  code: string;
  status: LeagueStatus;
  paused: boolean;
  pausedAt: Date | null;
  version: number;
  endVoteOpen: boolean;
  endVoteOpenedBy: string | null;
  endVoteSubjectId: string | null;
  lastSoldLotId: string | null;
  lastSoldAt: Date | null;
  recoveryWarning: string | null;
  settings: LeagueSettings;

  currentLot: LotDoc | null;
  activeRound: 1 | 2;
  members: Map<string, LiveMemberState>;
  players: Map<string, PlayerDoc>;
  roundLots: LotDoc[];
  recentBids: Array<BidDoc & { teamName: string }>;
  bidIdsSeen: Set<string>; // key: `${lotId}:${clientBidId}`
  skipVotes: Map<string, "yes" | "no">;
  endVotes: Map<string, "yes" | "no">;

  // Write-behind queues
  pendingBids: BidDoc[];
  dirtyLot: LiveLotUpdate | null;
  dirtyHeartbeatAt: Date | null;
  flushTimer: NodeJS.Timeout | null;
  flushing: Promise<void> | null;
}

export class AuctionService {
  private emitter: AuctionEmitter = noopEmitter;
  private sweeperInterval: NodeJS.Timeout | null = null;
  private lotTimers = new Map<string, NodeJS.Timeout>();
  private interstitialTimers = new Map<string, NodeJS.Timeout>();
  private finalizingLots = new Set<string>();
  private states = new Map<string, LiveAuctionState>();
  private loadingStates = new Map<string, Promise<LiveAuctionState | null>>();
  private leagueQueues = new Map<string, Promise<unknown>>();

  setEmitter(emitter: AuctionEmitter): void {
    this.emitter = emitter;
  }

  /** Serialize async operations per league so concurrent calls never interleave. */
  private runSerialized<T>(leagueId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.leagueQueues.get(leagueId) ?? Promise.resolve();
    const next = prev.catch(() => {}).then(fn);
    this.leagueQueues.set(leagueId, next);
    next.finally(() => {
      if (this.leagueQueues.get(leagueId) === next) {
        this.leagueQueues.delete(leagueId);
      }
    });
    return next;
  }

  /** Exposed for tests & crash simulation */
  clearMemoryState(leagueId?: string): void {
    if (leagueId) {
      const s = this.states.get(leagueId);
      if (s?.flushTimer) clearTimeout(s.flushTimer);
      if (s?.currentLot) this.clearLotTimer(s.currentLot._id);
      this.states.delete(leagueId);
    } else {
      for (const s of this.states.values()) {
        if (s.flushTimer) clearTimeout(s.flushTimer);
      }
      for (const t of this.lotTimers.values()) clearTimeout(t);
      this.lotTimers.clear();
      this.states.clear();
    }
  }

  /** Exposed for tests & diagnostics */
  getMemoryState(leagueId: string): LiveAuctionState | undefined {
    return this.states.get(leagueId);
  }

  /** Lightweight memory-only sweeper (zero DB reads per tick) */
  startSweeper(): void {
    if (this.sweeperInterval) return;
    this.sweeperInterval = setInterval(() => {
      this.sweepOverdueLotsInMemory();
    }, 500);
    this.sweeperInterval.unref();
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
    for (const s of this.states.values()) {
      if (s.flushTimer) {
        clearTimeout(s.flushTimer);
        s.flushTimer = null;
      }
    }
  }

  private sweepOverdueLotsInMemory(): void {
    const nowMs = Date.now();
    for (const state of this.states.values()) {
      if (state.paused) continue;
      if (state.status !== "ROUND1" && state.status !== "ROUND2") continue;
      const lot = state.currentLot;
      if (lot && lot.status === "LIVE" && lot.endsAt && lot.endsAt.getTime() <= nowMs) {
        this.finalizeLot(state.leagueId, lot._id).catch((err) => {
          logger.error({ err, leagueId: state.leagueId, lotId: lot._id }, "In-memory sweeper finalize failed");
        });
      }
    }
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
    t.unref();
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
    t.unref();
    this.interstitialTimers.set(leagueId, t);
  }

  private scheduleFlush(state: LiveAuctionState): void {
    if (state.flushTimer) return;
    state.flushTimer = setTimeout(() => {
      state.flushTimer = null;
      this.flushLeague(state.leagueId).catch((err) => {
        logger.error({ err, leagueId: state.leagueId }, "Write-behind flush failed");
      });
    }, WRITE_BEHIND_FLUSH_MS);
    state.flushTimer.unref();
  }

  /** Flush queued bids and coalesced lot state to MongoDB via bulkWrite. */
  async flushLeague(leagueId: string): Promise<void> {
    const state = this.states.get(leagueId);
    if (!state) return;
    if (state.flushTimer) {
      clearTimeout(state.flushTimer);
      state.flushTimer = null;
    }
    if (state.flushing) {
      await state.flushing;
      if (state.pendingBids.length === 0 && !state.dirtyLot && !state.dirtyHeartbeatAt) {
        return;
      }
    }

    const bidsToWrite = state.pendingBids.splice(0, state.pendingBids.length);
    const lotUpdate = state.dirtyLot;
    state.dirtyLot = null;
    const hb = state.dirtyHeartbeatAt;
    state.dirtyHeartbeatAt = null;

    if (bidsToWrite.length === 0 && !lotUpdate && !hb) return;

    const work = (async () => {
      const c = cols();
      const tasks: Promise<unknown>[] = [];

      if (bidsToWrite.length > 0) {
        const bidOps: AnyBulkWriteOperation<BidDoc>[] = bidsToWrite.map((b) => ({
          updateOne: {
            filter: { lotId: b.lotId, clientBidId: b.clientBidId },
            update: { $setOnInsert: b },
            upsert: true,
          },
        }));
        tasks.push(c.bids.bulkWrite(bidOps, { ordered: false, writeConcern: { w: 1 } }));
      }

      if (lotUpdate) {
        tasks.push(
          c.lots.updateOne(
            { _id: lotUpdate.lotId, status: "LIVE", version: { $lt: lotUpdate.version } },
            {
              $set: {
                currentBid: lotUpdate.currentBid,
                currentBidderId: lotUpdate.currentBidderId,
                bidCount: lotUpdate.bidCount,
                endsAt: lotUpdate.endsAt,
                version: lotUpdate.version,
                updatedAt: lotUpdate.updatedAt,
              },
            },
            { writeConcern: { w: 1 } }
          )
        );
      }

      if (hb) {
        tasks.push(
          c.leagues.updateOne(
            { _id: leagueId },
            { $set: { lastHeartbeatAt: hb, version: state.version } },
            { writeConcern: { w: 1 } }
          )
        );
      }

      try {
        await Promise.all(tasks);
      } catch (err) {
        // Put unsaved bids back so next flush retries them
        state.pendingBids.unshift(...bidsToWrite);
        if (lotUpdate && (!state.dirtyLot || state.dirtyLot.version < lotUpdate.version)) {
          state.dirtyLot = lotUpdate;
        }
        throw err;
      }
    })();

    state.flushing = work;
    try {
      await work;
    } finally {
      if (state.flushing === work) state.flushing = null;
    }
  }

  async flushAll(): Promise<void> {
    await Promise.all(Array.from(this.states.keys()).map((id) => this.flushLeague(id)));
  }

  /** Load or reload a league's authoritative state into memory from MongoDB. */
  async loadLeagueState(leagueId: string): Promise<LiveAuctionState | null> {
    const existingLoad = this.loadingStates.get(leagueId);
    if (existingLoad) return existingLoad;

    const promise = (async () => {
      const c = cols();
      const league = await c.leagues.findOne({ _id: leagueId });
      if (!league) return null;

      const activeRound: 1 | 2 = league.status === "ROUND2" ? 2 : 1;
      const [members, roundLots, players] = await Promise.all([
        c.memberships.find({ leagueId }).toArray(),
        c.lots.find({ leagueId, round: activeRound }).sort({ order: 1 }).toArray(),
        c.players.find({ leagueId }).toArray(),
      ]);

      const userIds = members.map((m) => m.userId);
      const users =
        userIds.length > 0
          ? await c.users
              .find({ _id: { $in: userIds } }, { projection: { _id: 1, name: 1 } })
              .toArray()
          : [];
      const userNameMap = new Map(users.map((u) => [u._id, u.name]));

      const memberMap = new Map<string, LiveMemberState>();
      for (const m of members) {
        memberMap.set(m.userId, {
          _id: m._id,
          userId: m.userId,
          name: userNameMap.get(m.userId) ?? "Manager",
          teamName: m.teamName,
          teamColor: m.teamColor,
          role: m.role,
          budgetRemaining: m.budgetRemaining,
          squadCount: m.squadCount,
          ready: m.ready,
        });
      }

      const playerMap = new Map(players.map((p) => [p._id, p]));
      const liveLot = roundLots.find((l) => l.status === "LIVE") ?? null;

      const [recentBidsRaw, skipVotesRaw, endVotesRaw] = await Promise.all([
        liveLot
          ? c.bids.find({ lotId: liveLot._id }).sort({ at: -1 }).limit(MAX_RECENT_BIDS).toArray()
          : Promise.resolve([]),
        liveLot
          ? c.votes.find({ type: "skip", subjectId: liveLot._id }).toArray()
          : Promise.resolve([]),
        league.endVoteOpen && league.endVoteSubjectId
          ? c.votes.find({ type: "end", subjectId: league.endVoteSubjectId }).toArray()
          : Promise.resolve([]),
      ]);

      const recentBids = recentBidsRaw.map((b) => ({
        ...b,
        teamName: memberMap.get(b.userId)?.teamName ?? "Manager",
      }));
      const bidIdsSeen = new Set(recentBidsRaw.map((b) => `${b.lotId}:${b.clientBidId}`));

      const skipVotes = new Map<string, "yes" | "no">();
      for (const v of skipVotesRaw) skipVotes.set(v.userId, v.choice);

      const endVotes = new Map<string, "yes" | "no">();
      for (const v of endVotesRaw) endVotes.set(v.userId, v.choice);

      const state: LiveAuctionState = {
        leagueId: league._id,
        name: league.name,
        code: league.code,
        status: league.status,
        paused: league.paused,
        pausedAt: league.pausedAt ?? null,
        version: league.version,
        endVoteOpen: Boolean(league.endVoteOpen),
        endVoteOpenedBy: league.endVoteOpenedBy ?? null,
        endVoteSubjectId: league.endVoteSubjectId ?? null,
        lastSoldLotId: league.lastSoldLotId ?? null,
        lastSoldAt: league.lastSoldAt ?? null,
        recoveryWarning: league.recoveryWarning ?? null,
        settings: league.settings,
        currentLot: liveLot ? { ...liveLot } : null,
        activeRound,
        members: memberMap,
        players: playerMap,
        roundLots: roundLots.map((l) => ({ ...l })),
        recentBids,
        bidIdsSeen,
        skipVotes,
        endVotes,
        pendingBids: [],
        dirtyLot: null,
        dirtyHeartbeatAt: null,
        flushTimer: null,
        flushing: null,
      };

      const old = this.states.get(leagueId);
      if (old?.flushTimer) clearTimeout(old.flushTimer);
      this.states.set(leagueId, state);
      return state;
    })();

    this.loadingStates.set(leagueId, promise);
    try {
      return await promise;
    } finally {
      this.loadingStates.delete(leagueId);
    }
  }

  private async ensureState(leagueId: string): Promise<LiveAuctionState | null> {
    const existing = this.states.get(leagueId);
    if (existing) return existing;
    return this.loadLeagueState(leagueId);
  }

  /** Boot recovery: rebuild memory from Mongo, auto-pause if crashed, warn admin. */
  async recoverOnBoot(): Promise<void> {
    const c = cols();
    const now = new Date();
    const leagues = await c.leagues.find({ status: { $in: ["ROUND1", "ROUND2"] } }).toArray();
    for (const league of leagues) {
      const liveLot = await c.lots.findOne({ leagueId: league._id, status: "LIVE" });
      const wasDownLong =
        Boolean(league.lastHeartbeatAt) && now.getTime() - league.lastHeartbeatAt!.getTime() > 5000;
      const warningMsg =
        "Server restarted during an active auction. Up to 200ms of un-flushed bids may be missing. Review the current bid and resume when ready.";

      // Reconcile bid log if persisted bids show a higher bid than lot doc
      if (liveLot) {
        const latestBid = await c.bids.find({ lotId: liveLot._id }).sort({ amount: -1, at: -1 }).limit(1).next();
        if (latestBid && latestBid.amount > liveLot.currentBid) {
          const bidCount = await c.bids.countDocuments({ lotId: liveLot._id });
          await c.lots.updateOne(
            { _id: liveLot._id },
            {
              $set: {
                currentBid: latestBid.amount,
                currentBidderId: latestBid.userId,
                bidCount: Math.max(liveLot.bidCount, bidCount),
                updatedAt: now,
              },
              $inc: { version: 1 },
            }
          );
          liveLot.currentBid = latestBid.amount;
          liveLot.currentBidderId = latestBid.userId;
        }
      }

      if (wasDownLong && !league.paused) {
        await c.leagues.updateOne(
          { _id: league._id },
          {
            $set: {
              paused: true,
              pausedAt: now,
              recoveryWarning: warningMsg,
              updatedAt: now,
            },
            $inc: { version: 1 },
          }
        );
        await logAudit({
          leagueId: league._id,
          actorId: "system",
          action: "auction.auto_pause_recovery",
          details: { reason: "Server restarted after downtime", warning: warningMsg },
        });
      }

      // If overdue and not auto-paused, finalize immediately
      if (liveLot && liveLot.endsAt && liveLot.endsAt.getTime() <= now.getTime() && !wasDownLong && !league.paused) {
        await this.loadLeagueState(league._id);
        await this.finalizeLot(league._id, liveLot._id);
        continue;
      }

      const state = await this.loadLeagueState(league._id);
      if (state && state.currentLot && state.currentLot.endsAt && !state.paused) {
        this.scheduleLotTimer(state.currentLot._id, league._id, state.currentLot.endsAt);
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
            recoveryWarning: null,
            lastHeartbeatAt: now,
            updatedAt: now,
          },
          $inc: { version: 1 },
        },
        { session }
      );
      await logAudit({ leagueId, actorId, action: "auction.start_round1", details: { lotCount: lots.length } }, session);
    });

    await this.loadLeagueState(leagueId);
    await this.promoteNextLot(leagueId, 1);
    notifyLeague(leagueId, {
      category: "auction",
      title: "Auction Round 1 started",
      body: `${league.name} auction is now live!`,
      link: `/leagues/${leagueId}/auction`,
    }).catch(() => {});
    return { ok: true, code: "OK", message: "Round 1 started." };
  }

  async promoteNextLot(leagueId: string, round: 1 | 2): Promise<LotDoc | null> {
    return this.runSerialized(leagueId, async () => {
      const c = cols();
      const league = await c.leagues.findOne({ _id: leagueId });
      if (!league) return null;
      if (league.status !== (round === 1 ? "ROUND1" : "ROUND2")) return null;
      if (league.paused) return null;

      const eligibleManagers = await c.memberships
        .find({ leagueId, role: { $in: ["admin", "manager"] } })
        .toArray();
      const anyOpen = eligibleManagers.some((m) => m.squadCount < league.settings.maxSquad);
      if (!anyOpen) {
        await this.endRoundInner(leagueId, "system");
        return null;
      }

      const existingLive = await c.lots.findOne({ leagueId, status: "LIVE" });
      if (existingLive) {
        await this.loadLeagueState(leagueId);
        return existingLive;
      }

      const nextQueued = await c.lots
        .find({ leagueId, round, status: "QUEUED" })
        .sort({ order: 1 })
        .limit(1)
        .next();

      if (!nextQueued) {
        await this.endRoundInner(leagueId, "system");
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

      await c.leagues.updateOne(
        { _id: leagueId },
        { $set: { lastHeartbeatAt: now, updatedAt: now }, $inc: { version: 1 } }
      );

      const state = await this.ensureState(leagueId);
      if (state) {
        state.currentLot = { ...updated };
        state.version += 1;
        state.recentBids = [];
        state.bidIdsSeen.clear();
        state.skipVotes.clear();
        const idx = state.roundLots.findIndex((l) => l._id === updated._id);
        if (idx !== -1) state.roundLots[idx] = { ...updated };
      }

      this.scheduleLotTimer(updated._id, leagueId, endsAt);
      const snapshot = await this.getSnapshot(leagueId);
      this.emitter.emitToLeague(leagueId, "auction:lot", snapshot);
      return updated;
    });
  }

  /**
   * HOT PATH: Validate and commit bids purely in memory with zero DB reads.
   * Serialized per league via runSerialized(). Write-behind flushes in <=200ms.
   */
  async placeBid(input: {
    leagueId: string;
    userId: string;
    lotId: string;
    amount: number;
    clientBidId: string;
    expectedCurrent?: number;
  }): Promise<ActionAck<{ lotId: string; amount: number; endsAt: string; version: number }>> {
    const t0 = performance.now();
    const { leagueId, userId, lotId, clientBidId } = input;
    const amount = roundCr(input.amount);

    const state = await this.ensureState(leagueId);
    if (!state) {
      recordBidLatency(performance.now() - t0, false);
      return { ok: false, code: "ERROR", message: "League not found." };
    }

    const result = await this.runSerialized<
      ActionAck<{ lotId: string; amount: number; endsAt: string; version: number }>
    >(leagueId, async () => {
      // --- Pure synchronous critical section (no awaits!) ---
      if (state.status !== "ROUND1" && state.status !== "ROUND2") {
        return { ok: false, code: "NOT_LIVE", message: "Auction is not active." };
      }
      if (state.paused) {
        return { ok: false, code: "PAUSED", message: "Auction is paused." };
      }

      const member = state.members.get(userId);
      if (!member || member.role === "spectator") {
        return { ok: false, code: "NOT_ELIGIBLE", message: "Spectators cannot place bids." };
      }
      if (member.squadCount >= state.settings.maxSquad) {
        return { ok: false, code: "NOT_ELIGIBLE", message: "Your squad is already full." };
      }

      const lot = state.currentLot;
      if (!lot || lot._id !== lotId || lot.status !== "LIVE") {
        return { ok: false, code: "NOT_LIVE", message: "This lot is no longer live." };
      }

      const nowMs = Date.now();
      if (!lot.endsAt || nowMs >= lot.endsAt.getTime()) {
        return { ok: false, code: "TOO_LATE", message: "Bidding window has closed." };
      }

      // Idempotency check in memory
      const seenKey = `${lotId}:${clientBidId}`;
      if (state.bidIdsSeen.has(seenKey)) {
        const prev = state.recentBids.find((b) => b.lotId === lotId && b.clientBidId === clientBidId);
        return {
          ok: true,
          code: "DUPLICATE",
          message: "Bid already recorded.",
          data: {
            lotId,
            amount: prev?.amount ?? lot.currentBid,
            endsAt: lot.endsAt.toISOString(),
            version: state.version,
          },
        };
      }

      if (lot.currentBidderId === userId) {
        return { ok: false, code: "NOT_ELIGIBLE", message: "You are already the highest bidder." };
      }

      if (input.expectedCurrent !== undefined && roundCr(input.expectedCurrent) !== roundCr(lot.currentBid)) {
        return { ok: false, code: "OUTBID", message: "Someone placed a higher bid first." };
      }

      const player = state.players.get(lot.playerId);
      const basePrice = player?.basePrice ?? state.settings.defaultBasePrice;
      const nextValid = getNextValidBid(lot.currentBid, lot.bidCount, basePrice, state.settings.bidLadder);

      if (state.settings.allowJumpBids) {
        if (amount < nextValid) {
          return { ok: false, code: "INVALID_AMOUNT", message: `Minimum bid is ${nextValid.toFixed(2)} Cr.` };
        }
      } else if (Math.abs(amount - nextValid) > 0.001) {
        return { ok: false, code: "INVALID_AMOUNT", message: `Next valid bid is ${nextValid.toFixed(2)} Cr.` };
      }

      if (!canAffordBid(amount, member.budgetRemaining, member.squadCount, state.settings)) {
        return { ok: false, code: "BUDGET", message: "Insufficient reserve-safe budget for minimum squad." };
      }

      // In-memory commit
      const now = new Date(nowMs);
      const resetMs = state.settings.bidResetSeconds * 1000;
      const newEndsAt = new Date(Math.max(lot.endsAt.getTime(), nowMs + resetMs));

      lot.currentBid = amount;
      lot.currentBidderId = userId;
      lot.bidCount += 1;
      lot.version += 1;
      lot.endsAt = newEndsAt;
      lot.updatedAt = now;
      state.version += 1;

      const idx = state.roundLots.findIndex((l) => l._id === lot._id);
      if (idx !== -1) state.roundLots[idx] = { ...lot };

      const bidDoc: BidDoc = {
        _id: nanoid(12),
        leagueId,
        lotId,
        userId,
        amount,
        at: now,
        clientBidId,
      };
      state.bidIdsSeen.add(seenKey);
      state.recentBids.unshift({ ...bidDoc, teamName: member.teamName });
      if (state.recentBids.length > MAX_RECENT_BIDS) state.recentBids.pop();

      // Queue write-behind persistence
      state.pendingBids.push(bidDoc);
      state.dirtyLot = {
        lotId: lot._id,
        currentBid: lot.currentBid,
        currentBidderId: lot.currentBidderId,
        bidCount: lot.bidCount,
        endsAt: lot.endsAt,
        version: lot.version,
        updatedAt: now,
      };
      state.dirtyHeartbeatAt = now;
      this.scheduleFlush(state);

      // Re-arm single lot timer
      this.scheduleLotTimer(lotId, leagueId, newEndsAt);

      // Emit compact delta (~180 bytes instead of ~6.5 KB snapshot)
      const delta: AuctionBidDelta = {
        type: "bid",
        leagueId,
        lotId,
        amount,
        bidderId: userId,
        bidderTeamName: member.teamName,
        bidCount: lot.bidCount,
        endsAt: newEndsAt.toISOString(),
        version: state.version,
        lotVersion: lot.version,
        clientBidId,
        serverNow: now.toISOString(),
      };
      this.emitter.emitToLeague(leagueId, "auction:bid", delta);

      return {
        ok: true,
        code: "OK",
        message: `Bid placed: ${amount.toFixed(2)} Cr`,
        data: { lotId, amount, endsAt: newEndsAt.toISOString(), version: state.version },
      };
    });

    recordBidLatency(performance.now() - t0, result.ok);
    return result;
  }

  /**
   * DURABILITY BOUNDARY: Flush pending bids, then finalize SOLD/UNSOLD synchronously
   * in a MongoDB transaction before emitting the batched delta.
   */
  async finalizeLot(leagueId: string, lotId: string): Promise<ActionAck> {
    if (this.finalizingLots.has(lotId)) {
      return { ok: true, code: "NOOP", message: "Already finalizing." };
    }
    this.finalizingLots.add(lotId);
    this.clearLotTimer(lotId);

    try {
      return await this.runSerialized(leagueId, async () => {
        await this.flushLeague(leagueId);
        const c = cols();
        let roundCompleted: 1 | 2 | null = null;
        let interstitialMs = 3000;
        let soldDelta: AuctionSoldDelta | null = null;

        await withTransaction(async (session) => {
          const league = await c.leagues.findOne({ _id: leagueId }, { session });
          if (!league) return;
          interstitialMs = league.settings.interstitialSeconds * 1000;
          if (league.paused) return;

          const lot = await c.lots.findOne({ _id: lotId, leagueId, status: "LIVE" }, { session });
          if (!lot) return; // Idempotent no-op if already finalized

          const now = new Date();
          const isSold = lot.bidCount > 0 && lot.currentBidderId !== null;
          const targetStatus: "SOLD" | "UNSOLD" = isSold ? "SOLD" : "UNSOLD";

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

          const budgetUpdates: AuctionSoldDelta["budgetUpdates"] = [];
          let winnerTeam: string | undefined;

          if (isSold && lot.currentBidderId) {
            const winner = await c.memberships.findOne({ leagueId, userId: lot.currentBidderId }, { session });
            if (winner) {
              const newBudget = Math.max(0, roundCr(winner.budgetRemaining - lot.currentBid));
              const newCount = winner.squadCount + 1;
              winnerTeam = winner.teamName;
              await c.memberships.updateOne(
                { _id: winner._id },
                { $set: { budgetRemaining: newBudget, squadCount: newCount } },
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
              budgetUpdates.push({
                userId: winner.userId,
                budgetRemaining: newBudget,
                squadCount: newCount,
                isSpectator: winner.role === "spectator" || newCount >= league.settings.maxSquad,
              });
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

          // Sync memory state inside commit boundary
          const state = this.states.get(leagueId);
          let completedInRound = 0;
          let remainingInRound = 0;
          let playerName = "Unknown";
          let franchise = "";

          if (state) {
            state.currentLot = null;
            state.version += 1;
            if (isSold) {
              state.lastSoldLotId = lot._id;
              state.lastSoldAt = now;
            }
            const rIdx = state.roundLots.findIndex((l) => l._id === lot._id);
            if (rIdx !== -1) state.roundLots[rIdx] = { ...updatedLot };
            for (const bu of budgetUpdates) {
              const m = state.members.get(bu.userId);
              if (m) {
                m.budgetRemaining = bu.budgetRemaining;
                m.squadCount = bu.squadCount;
              }
            }
            completedInRound = state.roundLots.filter((l) => ["SOLD", "UNSOLD", "SKIPPED"].includes(l.status)).length;
            remainingInRound = Math.max(0, state.roundLots.length - completedInRound);
            const p = state.players.get(lot.playerId);
            playerName = p?.name ?? "Unknown";
            franchise = p?.franchise ?? "";
          } else {
            const p = await c.players.findOne({ _id: lot.playerId }, { session });
            playerName = p?.name ?? "Unknown";
            franchise = p?.franchise ?? "";
          }

          roundCompleted = lot.round;
          soldDelta = {
            type: isSold ? "sold" : "unsold",
            leagueId,
            lotId: lot._id,
            status: targetStatus,
            playerId: lot.playerId,
            playerName,
            franchise,
            round: lot.round,
            winnerId: isSold ? lot.currentBidderId : null,
            winnerTeam,
            finalPrice: isSold ? lot.currentBid : null,
            budgetUpdates,
            completedInRound,
            remainingInRound,
            version: state?.version ?? league.version + 1,
            lastSoldLotId: isSold ? lot._id : league.lastSoldLotId ?? null,
            lastSoldAt: isSold ? now.toISOString() : league.lastSoldAt ? league.lastSoldAt.toISOString() : null,
            serverNow: now.toISOString(),
          };
        });

        if (soldDelta && roundCompleted) {
          const d = soldDelta as AuctionSoldDelta;
          this.emitter.emitToLeague(leagueId, d.status === "SOLD" ? "auction:sold" : "auction:unsold", d);
          this.scheduleNextLot(leagueId, roundCompleted, interstitialMs);
        }

        return { ok: true, code: "OK", message: "Lot finalized." };
      });
    } finally {
      this.finalizingLots.delete(lotId);
    }
  }

  private getEligibleManagers(members: Array<{ role: MemberRole; squadCount: number; userId: string }>, maxSquad: number) {
    return members.filter((m) => m.role !== "spectator" && m.squadCount < maxSquad);
  }

  async proposeOrCastSkipVote(
    leagueId: string,
    userId: string,
    lotId: string,
    choice: "yes" | "no" = "yes"
  ): Promise<ActionAck> {
    return this.runSerialized(leagueId, async () => {
      await this.flushLeague(leagueId);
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

      const state = this.states.get(leagueId);
      if (state) state.skipVotes.set(userId, choice);

      if (yesCount >= needed && eligible.length > 0) {
        this.clearLotTimer(lotId);
        const skipped = await c.lots.findOneAndUpdate(
          { _id: lotId, status: "LIVE", bidCount: 0 },
          { $set: { status: "SKIPPED", endsAt: null, updatedAt: new Date() }, $inc: { version: 1 } },
          { returnDocument: "after" }
        );
        if (skipped) {
          if (state) {
            state.currentLot = null;
            state.skipVotes.clear();
            state.version += 1;
            const rIdx = state.roundLots.findIndex((l) => l._id === lotId);
            if (rIdx !== -1) state.roundLots[rIdx] = { ...skipped };
          }
          const snapshot = await this.getSnapshot(leagueId);
          this.emitter.emitToLeague(leagueId, "auction:unsold", snapshot);
          this.scheduleNextLot(leagueId, lot.round, league.settings.interstitialSeconds * 1000);
          return { ok: true, code: "SKIPPED", message: "Skip vote passed! Player moved to Unsold list." };
        }
      }

      const snapshot = await this.getSnapshot(leagueId);
      this.emitter.emitToLeague(leagueId, "auction:skipVote", snapshot);
      return { ok: true, code: "OK", message: `Skip vote recorded (${yesCount}/${needed}).` };
    });
  }

  async openEndVote(leagueId: string, userId: string): Promise<ActionAck> {
    return this.runSerialized(leagueId, async () => {
      await this.flushLeague(leagueId);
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

      const state = this.states.get(leagueId);
      if (state) {
        state.endVoteOpen = true;
        state.endVoteOpenedBy = userId;
        state.endVoteSubjectId = subjectId;
        state.endVotes.set(userId, "yes");
        state.version += 1;
      }

      const check = await this.evaluateEndVote(leagueId, subjectId, eligible.length);
      if (check.closed) {
        return { ok: true, code: "CLOSED", message: "Unanimous vote passed! Auction permanently closed." };
      }

      notifyLeague(
        leagueId,
        {
          category: "auction",
          title: "End Auction vote opened",
          body: "All eligible managers must vote yes to permanently close the auction.",
          link: `/leagues/${leagueId}/auction`,
        },
        userId
      ).catch(() => {});
      const snapshot = await this.getSnapshot(leagueId);
      this.emitter.emitToLeague(leagueId, "auction:state", snapshot);
      return { ok: true, code: "OK", message: "End Auction vote opened." };
    });
  }

  async castEndVote(leagueId: string, userId: string, choice: "yes" | "no"): Promise<ActionAck> {
    return this.runSerialized(leagueId, async () => {
      await this.flushLeague(leagueId);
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

      const state = this.states.get(leagueId);
      if (state) state.endVotes.set(userId, choice);

      if (choice === "no") {
        await c.leagues.updateOne(
          { _id: leagueId },
          {
            $set: { endVoteOpen: false, endVoteOpenedBy: null, endVoteSubjectId: null, updatedAt: new Date() },
            $inc: { version: 1 },
          }
        );
        if (state) {
          state.endVoteOpen = false;
          state.endVoteOpenedBy = null;
          state.endVoteSubjectId = null;
          state.endVotes.clear();
          state.version += 1;
        }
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
    });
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
          $set: { status: "AUCTION_CLOSED", paused: false, endVoteOpen: false, updatedAt: new Date() },
          $inc: { version: 1 },
        }
      );
      await logAudit({ leagueId, actorId: "system", action: "auction.end_vote_passed", details: { yesCount } });
      await this.loadLeagueState(leagueId);
      const snapshot = await this.getSnapshot(leagueId);
      this.emitter.emitToLeague(leagueId, "auction:state", snapshot);
      return { closed: true, yesCount };
    }
    return { closed: false, yesCount };
  }

  async pause(leagueId: string, actorId: string): Promise<ActionAck> {
    return this.runSerialized(leagueId, async () => {
      await this.flushLeague(leagueId);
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

      const state = this.states.get(leagueId);
      if (state) {
        state.paused = true;
        state.pausedAt = now;
        state.version += 1;
      }

      const snapshot = await this.getSnapshot(leagueId);
      this.emitter.emitToLeague(leagueId, "auction:state", snapshot);
      return { ok: true, code: "OK", message: "Auction paused." };
    });
  }

  async resume(leagueId: string, actorId: string): Promise<ActionAck> {
    return this.runSerialized(leagueId, async () => {
      await this.flushLeague(leagueId);
      const c = cols();
      const league = await c.leagues.findOne({ _id: leagueId });
      if (!league) return { ok: false, code: "ERROR", message: "League not found." };
      if (!league.paused) return { ok: true, code: "NOOP", message: "Already running." };

      const now = new Date();
      const pausedMs = league.pausedAt ? Math.max(0, now.getTime() - league.pausedAt.getTime()) : 0;

      await c.leagues.updateOne(
        { _id: leagueId },
        {
          $set: {
            paused: false,
            pausedAt: null,
            recoveryWarning: null,
            lastHeartbeatAt: now,
            updatedAt: now,
          },
          $inc: { version: 1 },
        }
      );

      const liveLot = await c.lots.findOne({ leagueId, status: "LIVE" });
      let newEndsAt: Date | null = null;
      if (liveLot && liveLot.endsAt) {
        newEndsAt = new Date(Math.max(liveLot.endsAt.getTime() + pausedMs, now.getTime() + league.settings.bidResetSeconds * 1000));
        await c.lots.updateOne(
          { _id: liveLot._id },
          { $set: { endsAt: newEndsAt, updatedAt: now }, $inc: { version: 1 } }
        );
        this.scheduleLotTimer(liveLot._id, leagueId, newEndsAt);
      }

      await logAudit({ leagueId, actorId, action: "auction.resume", details: { pausedMs } });
      await this.loadLeagueState(leagueId);

      if (!liveLot && (league.status === "ROUND1" || league.status === "ROUND2")) {
        // release queue lock by scheduling immediate promote
        setImmediate(() => {
          this.promoteNextLot(leagueId, league.status === "ROUND1" ? 1 : 2).catch(() => {});
        });
      }

      const snapshot = await this.getSnapshot(leagueId);
      this.emitter.emitToLeague(leagueId, "auction:state", snapshot);
      return { ok: true, code: "OK", message: "Auction resumed." };
    });
  }

  async extendTimer(leagueId: string, actorId: string, extraSeconds = 10): Promise<ActionAck> {
    return this.runSerialized(leagueId, async () => {
      await this.flushLeague(leagueId);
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
      const state = this.states.get(leagueId);
      if (state && state.currentLot?._id === liveLot._id) {
        state.currentLot.endsAt = newEndsAt;
        state.currentLot.version += 1;
        state.version += 1;
      }
      await logAudit({ leagueId, actorId, action: "auction.extend_timer", details: { lotId: liveLot._id, extraSeconds } });
      const snapshot = await this.getSnapshot(leagueId);
      this.emitter.emitToLeague(leagueId, "auction:state", snapshot);
      return { ok: true, code: "OK", message: `Timer extended by ${extraSeconds}s.` };
    });
  }

  async undoLastSale(leagueId: string, actorId: string): Promise<ActionAck> {
    return this.runSerialized(leagueId, async () => {
      await this.flushLeague(leagueId);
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

        const currentLive = await c.lots.findOne({ leagueId, status: "LIVE" }, { session });
        if (currentLive) {
          this.clearLotTimer(currentLive._id);
          await c.lots.updateOne(
            { _id: currentLive._id },
            { $set: { status: "QUEUED", endsAt: null, updatedAt: new Date() }, $inc: { version: 1 } },
            { session }
          );
        }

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
        await this.loadLeagueState(leagueId);
        const snapshot = await this.getSnapshot(leagueId);
        this.emitter.emitToLeague(leagueId, "auction:lot", snapshot);
      }
      return result;
    });
  }

  private async endRoundInner(leagueId: string, actorId: string): Promise<ActionAck> {
    await this.flushLeague(leagueId);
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
      notifyLeague(leagueId, {
        category: "auction",
        title: "Round 1 complete — nominate unsold players",
        body: "Review the unsold list and nominate players for Round 2.",
        link: `/leagues/${leagueId}/unsold`,
      }).catch(() => {});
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
      notifyLeague(leagueId, {
        category: "auction",
        title: "Auction closed! Pick your Main 11",
        body: "Round 2 is finished. Lock your Main 11 for 2x points before match 1.",
        link: `/leagues/${leagueId}/squad`,
      }).catch(() => {});
    }

    await this.loadLeagueState(leagueId);
    const snapshot = await this.getSnapshot(leagueId);
    this.emitter.emitToLeague(leagueId, "auction:state", snapshot);
    return { ok: true, code: "OK", message: "Round ended." };
  }

  async endRound(leagueId: string, actorId: string): Promise<ActionAck> {
    return this.runSerialized(leagueId, () => this.endRoundInner(leagueId, actorId));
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
      await this.loadLeagueState(leagueId);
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

    await this.loadLeagueState(leagueId);
    await this.promoteNextLot(leagueId, 2);
    return { ok: true, code: "OK", message: `Round 2 started with ${lots.length} players.` };
  }

  /** Build snapshot purely from LiveAuctionState (0 DB reads when warm). */
  async getSnapshot(leagueId: string, viewerUserId?: string): Promise<AuctionSnapshot> {
    const state = await this.ensureState(leagueId);
    if (!state) throw new Error("League not found");

    const membersArr = Array.from(state.members.values());
    const eligible = this.getEligibleManagers(membersArr, state.settings.maxSquad);
    const skipNeeded =
      state.settings.skipVoteThreshold === "unanimous"
        ? eligible.length
        : Math.floor(eligible.length / 2) + 1;

    const skipYes = Array.from(state.skipVotes.values()).filter((v) => v === "yes").length;
    const skipNo = Array.from(state.skipVotes.values()).filter((v) => v === "no").length;
    const endYes = Array.from(state.endVotes.values()).filter((v) => v === "yes").length;
    const endNo = Array.from(state.endVotes.values()).filter((v) => v === "no").length;

    const completedInRound = state.roundLots.filter((l) => ["SOLD", "UNSOLD", "SKIPPED"].includes(l.status)).length;
    const currentLot = state.currentLot;
    const currentPlayer = currentLot ? state.players.get(currentLot.playerId) ?? null : null;

    const upcomingLots = state.roundLots
      .filter((l) => l.status === "QUEUED")
      .slice(0, 6)
      .map((l) => ({ _id: l._id, order: l.order, player: state.players.get(l.playerId) ?? null }));

    const recentActivity = state.roundLots
      .filter((l) => ["SOLD", "UNSOLD", "SKIPPED"].includes(l.status))
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
      .slice(0, MAX_RECENT_ACTIVITY)
      .map((l) => {
        const p = state.players.get(l.playerId);
        return {
          _id: l._id,
          status: l.status,
          playerName: p?.name ?? "Unknown",
          franchise: p?.franchise ?? "",
          winnerTeam: l.winnerId ? state.members.get(l.winnerId)?.teamName : undefined,
          finalPrice: l.finalPrice,
          round: l.round,
          updatedAt: l.updatedAt.toISOString(),
        };
      });

    const franchise = currentPlayer?.franchise ?? null;
    const fIdx = franchise ? state.settings.franchiseOrder.indexOf(franchise) : -1;

    return {
      serverNow: new Date().toISOString(),
      league: {
        _id: state.leagueId,
        name: state.name,
        code: state.code,
        status: state.status,
        paused: state.paused,
        version: state.version,
        endVoteOpen: state.endVoteOpen,
        endVoteSubjectId: state.endVoteSubjectId,
        lastSoldLotId: state.lastSoldLotId,
        lastSoldAt: state.lastSoldAt ? state.lastSoldAt.toISOString() : null,
        settings: state.settings,
      },
      currentLot: currentLot ? { ...currentLot, player: currentPlayer } : null,
      recentBids: state.recentBids.slice(0, MAX_RECENT_BIDS),
      skipVote: {
        active: state.skipVotes.size > 0,
        yesCount: skipYes,
        noCount: skipNo,
        needed: Math.max(1, skipNeeded),
        userChoice: viewerUserId ? state.skipVotes.get(viewerUserId) ?? null : null,
      },
      endVote: {
        active: state.endVoteOpen,
        yesCount: endYes,
        noCount: endNo,
        needed: Math.max(1, eligible.length),
        userChoice: viewerUserId ? state.endVotes.get(viewerUserId) ?? null : null,
      },
      members: membersArr.map((m) => ({
        userId: m.userId,
        name: m.name,
        teamName: m.teamName,
        teamColor: m.teamColor,
        role: m.role,
        budgetRemaining: m.budgetRemaining,
        squadCount: m.squadCount,
        ready: m.ready,
        isSpectator: m.role === "spectator" || m.squadCount >= state.settings.maxSquad,
      })),
      progress: {
        franchise,
        franchiseIndex: fIdx === -1 ? 0 : fIdx + 1,
        totalFranchises: state.settings.franchiseOrder.length,
        completedInRound,
        totalInRound: state.roundLots.length,
        remainingInRound: Math.max(0, state.roundLots.length - completedInRound),
      },
      upcomingLots,
      recentActivity,
      recoveryWarning: state.recoveryWarning,
    };
  }
}

export const auctionService = new AuctionService();
