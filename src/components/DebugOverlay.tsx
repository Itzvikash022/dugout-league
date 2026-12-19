"use client";

import { useEffect, useState } from "react";
import { useAuctionStore } from "@/hooks/useAuctionStore";

/**
 * Debug overlay enabled with ?debug=1 query param.
 * Shows socket transport, RTT, bid ack latency, server clock offset, and last 10 events.
 */
export function DebugOverlay() {
  const [enabled, setEnabled] = useState(false);
  const connected = useAuctionStore((s) => s.connected);
  const transport = useAuctionStore((s) => s.transport);
  const rttMs = useAuctionStore((s) => s.rttMs);
  const lastBidAckMs = useAuctionStore((s) => s.lastBidAckMs);
  const clockOffsetMs = useAuctionStore((s) => s.clockOffsetMs);
  const version = useAuctionStore((s) => s.snapshot?.league.version ?? 0);
  const events = useAuctionStore((s) => s.recentDebugEvents);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setEnabled(new URLSearchParams(window.location.search).get("debug") === "1");
    }
  }, []);

  if (!enabled) return null;

  return (
    <div className="fixed bottom-16 right-3 z-50 w-72 rounded-lg border border-secondary/40 bg-black/90 p-3 font-mono text-[11px] text-text-main shadow-xl backdrop-blur">
      <div className="mb-1.5 flex items-center justify-between border-b border-outline-subtle pb-1">
        <span className="font-bold text-secondary">PERF DEBUG</span>
        <span className={connected ? "text-green-400" : "text-red-400"}>
          {connected ? transport.toUpperCase() : "OFFLINE"}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-text-muted">
        <span>RTT:</span>
        <span className="text-right text-text-main">{rttMs !== null ? `${rttMs} ms` : "—"}</span>
        <span>Bid Ack:</span>
        <span className="text-right text-tertiary">{lastBidAckMs !== null ? `${lastBidAckMs} ms` : "—"}</span>
        <span>Clock Offset:</span>
        <span className="text-right text-text-main">{Math.round(clockOffsetMs)} ms</span>
        <span>League v:</span>
        <span className="text-right text-text-main">{version}</span>
      </div>
      <div className="mt-2 border-t border-outline-subtle pt-1.5">
        <div className="mb-1 text-[10px] uppercase tracking-wider text-text-dim">Last 10 Events</div>
        <div className="max-h-32 space-y-0.5 overflow-y-auto">
          {events.map((ev, i) => (
            <div key={`${ev.at}-${i}`} className="flex justify-between gap-2 text-[10px]">
              <span className="truncate text-text-muted">{ev.type}</span>
              <span className="shrink-0 tabular-nums text-secondary">
                v{ev.version ?? "?"} · {ev.delayMs}ms
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
