"use client";

import { useEffect, useRef, useCallback } from "react";
import { io, Socket } from "socket.io-client";
import type { ActionAck, AuctionBidDelta, AuctionSnapshot, AuctionSoldDelta } from "@/lib/types";
import { apiFetch } from "@/lib/api";
import { useAuctionStore } from "./useAuctionStore";

export function useLeagueSocket(leagueId: string) {
  const snapshot = useAuctionStore((s) => s.snapshot);
  const connected = useAuctionStore((s) => s.connected);
  const clockOffsetMs = useAuctionStore((s) => s.clockOffsetMs);
  const lastEvent = useAuctionStore((s) => s.lastEvent);
  const applySnapshot = useAuctionStore((s) => s.applySnapshot);
  const applyBidDelta = useAuctionStore((s) => s.applyBidDelta);
  const applySoldDelta = useAuctionStore((s) => s.applySoldDelta);
  const setConnected = useAuctionStore((s) => s.setConnected);
  const setRttMs = useAuctionStore((s) => s.setRttMs);
  const setLastBidAckMs = useAuctionStore((s) => s.setLastBidAckMs);
  const recordEvent = useAuctionStore((s) => s.recordEvent);
  const socketRef = useRef<Socket | null>(null);

  const refreshSnapshot = useCallback(async () => {
    try {
      const res = await apiFetch<{ ok: boolean; snapshot: AuctionSnapshot }>(
        `/api/leagues/${leagueId}/auction/snapshot`
      );
      if (res.ok && res.snapshot) {
        applySnapshot(res.snapshot, "snapshot:http");
      }
    } catch {
      // ignore transient poll failures
    }
  }, [leagueId, applySnapshot]);

  useEffect(() => {
    let active = true;
    refreshSnapshot();

    const socket = io({
      withCredentials: true,
      transports: ["websocket", "polling"],
    });
    socketRef.current = socket;

    const measureRtt = () => {
      if (!socket.connected) return;
      const t0 = performance.now();
      socket.emit("perf:ping", t0, () => {
        if (active) setRttMs(performance.now() - t0);
      });
    };

    socket.on("connect", () => {
      if (!active) return;
      const transportName = socket.io.engine?.transport?.name ?? "websocket";
      setConnected(true, transportName);
      socket.io.engine?.on("upgrade", (t) => {
        if (active) setConnected(true, t.name);
      });
      socket.emit("league:join", leagueId, (ack: { ok?: boolean; snapshot?: AuctionSnapshot }) => {
        if (ack?.ok && ack.snapshot) applySnapshot(ack.snapshot, "join");
      });
      measureRtt();
    });

    socket.on("disconnect", () => {
      if (!active) return;
      setConnected(false, "offline");
    });

    // Full snapshot events
    const snapshotEvents = ["auction:snapshot", "auction:lot", "auction:skipVote", "auction:state"];
    snapshotEvents.forEach((evt) => {
      socket.on(evt, (snap: AuctionSnapshot) => {
        if (snap?.league) applySnapshot(snap, evt);
      });
    });

    // Compact delta events (request full snapshot only on version gap)
    socket.on("auction:bid", (payload: AuctionBidDelta | AuctionSnapshot) => {
      if ("type" in payload && payload.type === "bid") {
        const applied = applyBidDelta(payload);
        if (!applied) refreshSnapshot();
      } else if ("league" in payload) {
        applySnapshot(payload, "auction:bid");
      }
    });

    const handleSold = (evt: "auction:sold" | "auction:unsold") => (payload: AuctionSoldDelta | AuctionSnapshot) => {
      if ("type" in payload && (payload.type === "sold" || payload.type === "unsold")) {
        const applied = applySoldDelta(payload);
        if (!applied) refreshSnapshot();
      } else if ("league" in payload) {
        applySnapshot(payload, evt);
      }
    };
    socket.on("auction:sold", handleSold("auction:sold"));
    socket.on("auction:unsold", handleSold("auction:unsold"));

    socket.on("leaderboard:updated", () => {
      recordEvent("leaderboard:updated");
    });

    // Lightweight RTT probe every 15s while connected
    const rttTimer = setInterval(() => {
      if (socket.connected) measureRtt();
    }, 15_000);

    // Polling fallback ONLY when socket is disconnected
    const pollTimer = setInterval(() => {
      if (!socket.connected) refreshSnapshot();
    }, 2000);

    return () => {
      active = false;
      clearInterval(rttTimer);
      clearInterval(pollTimer);
      socket.disconnect();
      socketRef.current = null;
    };
  }, [leagueId, applySnapshot, applyBidDelta, applySoldDelta, setConnected, setRttMs, recordEvent, refreshSnapshot]);

  const emitWithAck = useCallback(
    (event: string, payload: Record<string, unknown>): Promise<ActionAck> => {
      return new Promise((resolve) => {
        const sock = socketRef.current;
        if (!sock || !sock.connected) {
          resolve({ ok: false, code: "OFFLINE", message: "Socket disconnected. Retrying..." });
          return;
        }
        const t0 = performance.now();
        sock.emit(event, { leagueId, ...payload }, (ack: ActionAck) => {
          if (event === "auction:bid") {
            setLastBidAckMs(performance.now() - t0);
          }
          resolve(ack ?? { ok: false, code: "ERROR", message: "No response from server." });
        });
      });
    },
    [leagueId, setLastBidAckMs]
  );

  return {
    snapshot,
    connected,
    clockOffsetMs,
    lastEvent,
    refreshSnapshot,
    emitWithAck,
  };
}
