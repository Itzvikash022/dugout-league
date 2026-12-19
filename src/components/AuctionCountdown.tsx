"use client";

import { memo, useEffect, useState } from "react";

interface AuctionCountdownProps {
  endsAt: string | Date | null | undefined;
  paused: boolean;
  clockOffsetMs: number;
}

/**
 * Isolated countdown timer component.
 * Ticks locally from endsAt + server clock offset so the rest of the auction
 * page NEVER re-renders on timer ticks.
 */
export const AuctionCountdown = memo(function AuctionCountdown({
  endsAt,
  paused,
  clockOffsetMs,
}: AuctionCountdownProps) {
  const [timeLeft, setTimeLeft] = useState<number>(0);

  useEffect(() => {
    if (!endsAt) {
      setTimeLeft(0);
      return;
    }
    const target = typeof endsAt === "string" ? new Date(endsAt).getTime() : endsAt.getTime();
    const tick = () => {
      const serverNow = Date.now() + clockOffsetMs;
      setTimeLeft(Math.max(0, (target - serverNow) / 1000));
    };
    tick();
    if (paused) return;
    const timer = setInterval(tick, 100);
    return () => clearInterval(timer);
  }, [endsAt, paused, clockOffsetMs]);

  const urgent = timeLeft <= 5 && timeLeft > 0 && !paused;

  return (
    <div
      className={`flex flex-col items-center justify-center rounded-lg border px-5 py-3 min-w-[100px] transition-transform duration-150 ${
        urgent
          ? "border-primary bg-primary/20 text-primary scale-105"
          : "border-outline-subtle bg-surface-low text-secondary"
      }`}
    >
      <span className="text-[10px] font-semibold uppercase tracking-widest text-text-dim">Timer</span>
      <span className="font-display text-5xl font-bold tabular-nums leading-none">
        {Math.ceil(timeLeft)}s
      </span>
    </div>
  );
});
