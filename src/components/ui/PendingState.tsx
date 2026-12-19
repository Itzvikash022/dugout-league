"use client";

import { useEffect, useState } from "react";

interface PendingStateProps {
  title?: string;
  description?: string;
  seasonStartDate?: string;
  unlocks?: string[];
}

export function PendingState({
  title = "Season data is paused until match day",
  description = "Live match ingestion is switched off while the app runs in offline mode. Everything below activates automatically when the season begins.",
  seasonStartDate = "2027-03-27",
  unlocks = ["Live leaderboard", "Match feed & scorecards", "Player points breakdown", "Regret view"],
}: PendingStateProps) {
  const [countdown, setCountdown] = useState<{ d: number; h: number; m: number } | null>(null);

  useEffect(() => {
    const target = new Date(`${seasonStartDate}T14:00:00Z`).getTime();
    const calc = () => {
      const diff = Math.max(0, target - Date.now());
      const d = Math.floor(diff / 86_400_000);
      const h = Math.floor((diff % 86_400_000) / 3_600_000);
      const m = Math.floor((diff % 3_600_000) / 60_000);
      setCountdown({ d, h, m });
    };
    calc();
    const t = setInterval(calc, 30_000);
    return () => clearInterval(t);
  }, [seasonStartDate]);

  return (
    <div className="rounded-xl border border-outline-subtle bg-surface-lowest p-6 md:p-8 flex flex-col md:flex-row items-center gap-6">
      {/* Inline SVG illustration — zero external assets */}
      <svg
        width="120"
        height="100"
        viewBox="0 0 120 100"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect x="10" y="78" width="100" height="8" rx="4" fill="#16A34A" fillOpacity="0.35" />
        <rect x="44" y="24" width="6" height="58" rx="3" fill="#F59E0B" />
        <rect x="57" y="24" width="6" height="58" rx="3" fill="#F59E0B" />
        <rect x="70" y="24" width="6" height="58" rx="3" fill="#F59E0B" />
        <rect x="43" y="20" width="16" height="4" rx="2" fill="#FDE68A" />
        <rect x="61" y="20" width="16" height="4" rx="2" fill="#FDE68A" />
        <circle cx="28" cy="52" r="9" fill="#EF4444" />
        <path d="M22 46c4 4 8 8 12 12" stroke="#FCA5A5" strokeWidth="1.5" strokeDasharray="2 2" />
      </svg>

      <div className="space-y-3 text-center md:text-left flex-1 max-w-xl">
        <h2 className="font-display text-3xl font-bold text-text-main leading-tight">{title}</h2>
        <p className="text-sm text-text-muted leading-relaxed">{description}</p>

        {countdown && (
          <div className="inline-flex items-baseline gap-3 rounded-lg bg-surface-low px-4 py-2 border border-outline-subtle font-mono tabular-nums">
            <span className="text-lg font-bold text-tertiary">{countdown.d}d</span>
            <span className="text-sm text-text-muted">{countdown.h}h</span>
            <span className="text-sm text-text-muted">{countdown.m}m</span>
            <span className="font-sans text-xs text-text-dim">until {seasonStartDate}</span>
          </div>
        )}

        <div className="flex flex-wrap justify-center md:justify-start gap-2 pt-1">
          {unlocks.map((item) => (
            <span
              key={item}
              className="rounded-pill bg-surface-low border border-outline-subtle px-3 py-1 text-xs text-text-muted"
            >
              {item}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
