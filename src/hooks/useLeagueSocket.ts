"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { io, Socket } from "socket.io-client";
import type { ActionAck, AuctionSnapshot } from "@/lib/types";
import { apiFetch } from "@/lib/api";

export function useLeagueSocket(leagueId: string) {
  const [snapshot, setSnapshot] = useState<AuctionSnapshot | null>(null);
  const [connected, setConnected] = useState(false);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [lastEvent, setLastEvent] = useState<{ type: string; at: number } | null>(null);
  const socketRef = useRef<Socket | null>(null);

  const applySnapshot = useCallback((snap: AuctionSnapshot, type = "snapshot") => {
    setSnapshot((prev) => {
      if (prev && snap.league.version < prev.league.version) return prev;
      return snap;
    });
    if (snap.serverNow) {
      setClockOffsetMs(new Date(snap.serverNow).getTime() - Date.now());
    }
    setLastEvent({ type, at: Date.now() });
  }, []);

  const refreshSnapshot = useCallback(async () => {
    try {
      const res = await apiFetch<{ ok: boolean; snapshot: AuctionSnapshot }>(
        `/api/leagues/${leagueId}/auction/snapshot`
      );
      if (res.ok && res.snapshot) {
        applySnapshot(res.snapshot, "poll");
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

    socket.on("connect", () => {
      if (!active) return;
      setConnected(true);
      socket.emit("league:join", leagueId, (ack: { ok?: boolean; snapshot?: AuctionSnapshot }) => {
        if (ack?.ok && ack.snapshot) applySnapshot(ack.snapshot, "join");
      });
    });

    socket.on("disconnect", () => {
      if (!active) return;
      setConnected(false);
    });

    const events = ["auction:snapshot", "auction:lot", "auction:bid", "auction:sold", "auction:unsold", "auction:skipVote", "auction:state"];
    events.forEach((evt) => {
      socket.on(evt, (snap: AuctionSnapshot) => {
        if (snap?.league) applySnapshot(snap, evt);
      });
    });

    socket.on("leaderboard:updated", () => {
      setLastEvent({ type: "leaderboard:updated", at: Date.now() });
    });

    // Polling fallback every 2s when socket is disconnected
    const pollTimer = setInterval(() => {
      if (!socket.connected) {
        refreshSnapshot();
      }
    }, 2000);

    return () => {
      active = false;
      clearInterval(pollTimer);
      socket.disconnect();
      socketRef.current = null;
    };
  }, [leagueId, applySnapshot, refreshSnapshot]);

  const emitWithAck = useCallback(
    (event: string, payload: Record<string, unknown>): Promise<ActionAck> => {
      return new Promise((resolve) => {
        const sock = socketRef.current;
        if (!sock || !sock.connected) {
          resolve({ ok: false, code: "OFFLINE", message: "Socket disconnected. Retrying..." });
          return;
        }
        sock.emit(event, { leagueId, ...payload }, (ack: ActionAck) => {
          resolve(ack ?? { ok: false, code: "ERROR", message: "No response from server." });
        });
      });
    },
    [leagueId]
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
