"use client";

import { create } from "zustand";
import type { AuctionBidDelta, AuctionSnapshot, AuctionSoldDelta } from "@/lib/types";

export interface DebugEventEntry {
  type: string;
  version?: number;
  delayMs: number;
  at: number;
}

interface AuctionStoreState {
  snapshot: AuctionSnapshot | null;
  connected: boolean;
  transport: string;
  clockOffsetMs: number;
  rttMs: number | null;
  lastBidAckMs: number | null;
  lastEvent: { type: string; at: number } | null;
  recentDebugEvents: DebugEventEntry[];
  pendingOptimisticBidId: string | null;

  setConnected: (connected: boolean, transport?: string) => void;
  setRttMs: (rttMs: number) => void;
  setLastBidAckMs: (ms: number) => void;
  setPendingOptimisticBidId: (id: string | null) => void;
  applySnapshot: (snap: AuctionSnapshot, type?: string) => void;
  applyBidDelta: (delta: AuctionBidDelta) => boolean; // returns false if version gap detected
  applySoldDelta: (delta: AuctionSoldDelta) => boolean;
  recordEvent: (type: string, serverNow?: string, version?: number) => void;
  reset: () => void;
}

const MAX_DEBUG_EVENTS = 10;

export const useAuctionStore = create<AuctionStoreState>((set, get) => ({
  snapshot: null,
  connected: false,
  transport: "none",
  clockOffsetMs: 0,
  rttMs: null,
  lastBidAckMs: null,
  lastEvent: null,
  recentDebugEvents: [],
  pendingOptimisticBidId: null,

  setConnected: (connected, transport) =>
    set((s) => ({ connected, transport: transport ?? s.transport })),

  setRttMs: (rttMs) => set({ rttMs: Math.round(rttMs * 10) / 10 }),

  setLastBidAckMs: (ms) => set({ lastBidAckMs: Math.round(ms * 10) / 10 }),

  setPendingOptimisticBidId: (id) => set({ pendingOptimisticBidId: id }),

  recordEvent: (type, serverNow, version) => {
    const now = Date.now();
    const offset = get().clockOffsetMs;
    const delayMs = serverNow
      ? Math.max(0, Math.round(now + offset - new Date(serverNow).getTime()))
      : 0;
    set((s) => ({
      lastEvent: { type, at: now },
      recentDebugEvents: [{ type, version, delayMs, at: now }, ...s.recentDebugEvents].slice(0, MAX_DEBUG_EVENTS),
    }));
  },

  applySnapshot: (snap, type = "snapshot") => {
    const now = Date.now();
    const nextOffset = snap.serverNow ? new Date(snap.serverNow).getTime() - now : get().clockOffsetMs;
    set((s) => {
      if (s.snapshot && snap.league._id === s.snapshot.league._id && snap.league.version < s.snapshot.league.version) {
        return s;
      }
      const entry: DebugEventEntry = {
        type,
        version: snap.league.version,
        delayMs: 0,
        at: now,
      };
      return {
        snapshot: snap,
        clockOffsetMs: nextOffset,
        lastEvent: { type, at: now },
        recentDebugEvents: [entry, ...s.recentDebugEvents].slice(0, MAX_DEBUG_EVENTS),
      };
    });
  },

  applyBidDelta: (delta) => {
    const state = get();
    const snap = state.snapshot;
    if (!snap || snap.league._id !== delta.leagueId) return false;
    // Ignore stale deltas
    if (delta.version <= snap.league.version) return true;
    // Detect version gap -> caller should request fresh snapshot
    if (delta.version > snap.league.version + 1) return false;
    if (!snap.currentLot || snap.currentLot._id !== delta.lotId) return false;

    const now = Date.now();
    const delayMs = Math.max(0, Math.round(now + state.clockOffsetMs - new Date(delta.serverNow).getTime()));
    const alreadyInHistory = snap.recentBids.some((b) => b.clientBidId === delta.clientBidId);

    const updatedLot = {
      ...snap.currentLot,
      currentBid: delta.amount,
      currentBidderId: delta.bidderId,
      bidCount: delta.bidCount,
      endsAt: new Date(delta.endsAt),
      version: delta.lotVersion,
    };

    const nextBids = alreadyInHistory
      ? snap.recentBids
      : [
          {
            _id: `delta-${delta.clientBidId}`,
            leagueId: delta.leagueId,
            lotId: delta.lotId,
            userId: delta.bidderId,
            teamName: delta.bidderTeamName,
            amount: delta.amount,
            at: new Date(delta.serverNow),
            clientBidId: delta.clientBidId,
          },
          ...snap.recentBids,
        ].slice(0, 20);

    set({
      snapshot: {
        ...snap,
        serverNow: delta.serverNow,
        league: { ...snap.league, version: delta.version },
        currentLot: updatedLot,
        recentBids: nextBids,
      },
      lastEvent: { type: "auction:bid", at: now },
      recentDebugEvents: [
        { type: "auction:bid (delta)", version: delta.version, delayMs, at: now },
        ...state.recentDebugEvents,
      ].slice(0, MAX_DEBUG_EVENTS),
    });
    return true;
  },

  applySoldDelta: (delta) => {
    const state = get();
    const snap = state.snapshot;
    if (!snap || snap.league._id !== delta.leagueId) return false;
    if (delta.version <= snap.league.version) return true;
    if (delta.version > snap.league.version + 1) return false;

    const now = Date.now();
    const delayMs = Math.max(0, Math.round(now + state.clockOffsetMs - new Date(delta.serverNow).getTime()));
    const updateMap = new Map(delta.budgetUpdates.map((u) => [u.userId, u]));
    const members = snap.members.map((m) => {
      const upd = updateMap.get(m.userId);
      return upd
        ? { ...m, budgetRemaining: upd.budgetRemaining, squadCount: upd.squadCount, isSpectator: upd.isSpectator }
        : m;
    });

    const recentActivity = [
      {
        _id: delta.lotId,
        status: delta.status,
        playerName: delta.playerName,
        franchise: delta.franchise,
        winnerTeam: delta.winnerTeam,
        finalPrice: delta.finalPrice,
        round: delta.round,
        updatedAt: delta.serverNow,
      },
      ...snap.recentActivity.filter((a) => a._id !== delta.lotId),
    ].slice(0, 12);

    set({
      snapshot: {
        ...snap,
        serverNow: delta.serverNow,
        league: {
          ...snap.league,
          version: delta.version,
          lastSoldLotId: delta.lastSoldLotId,
          lastSoldAt: delta.lastSoldAt,
        },
        currentLot: null,
        members,
        recentActivity,
        progress: {
          ...snap.progress,
          completedInRound: delta.completedInRound,
          remainingInRound: delta.remainingInRound,
        },
      },
      lastEvent: { type: delta.status === "SOLD" ? "auction:sold" : "auction:unsold", at: now },
      recentDebugEvents: [
        { type: `auction:${delta.type} (delta)`, version: delta.version, delayMs, at: now },
        ...state.recentDebugEvents,
      ].slice(0, MAX_DEBUG_EVENTS),
    });
    return true;
  },

  reset: () =>
    set({
      snapshot: null,
      connected: false,
      transport: "none",
      clockOffsetMs: 0,
      rttMs: null,
      lastBidAckMs: null,
      lastEvent: null,
      recentDebugEvents: [],
      pendingOptimisticBidId: null,
    }),
}));
