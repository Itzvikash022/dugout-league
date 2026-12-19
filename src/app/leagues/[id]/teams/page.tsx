"use client";

import { useEffect, useMemo, useState, use } from "react";
import Link from "next/link";
import { LeagueNav } from "@/components/LeagueNav";
import { FranchiseCrest } from "@/components/ui/FranchiseCrest";
import { FRANCHISES, isOverseasPlayer } from "@/lib/franchises";
import { apiFetch } from "@/lib/api";
import type { PlayerDoc } from "@/lib/types";

export default function TeamsGridPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [players, setPlayers] = useState<PlayerDoc[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<{ ok: boolean; players: PlayerDoc[] }>(`/api/leagues/${id}/players`)
      .then((res) => {
        if (res.ok) setPlayers(res.players ?? []);
      })
      .finally(() => setLoading(false));
  }, [id]);

  const cards = useMemo(() => {
    return FRANCHISES.map((f) => {
      const list = players.filter((p) => p.franchise === f.code);
      const total = list.length;
      const overseas = list.filter((p) => isOverseasPlayer(p.nationality)).length;
      const bat = list.filter((p) => p.role === "Batter").length;
      const wk = list.filter((p) => p.role === "Wicketkeeper").length;
      const ar = list.filter((p) => p.role === "All-rounder").length;
      const bowl = list.filter((p) => p.role === "Bowler").length;
      return { ...f, total, overseas, bat, wk, ar, bowl };
    });
  }, [players]);

  return (
    <div className="min-h-screen bg-bg pb-20 md:pb-10">
      <LeagueNav leagueId={id} />
      <main className="mx-auto max-w-[1280px] px-4 py-6 md:px-6 space-y-6">
        <div className="border-b border-outline-subtle pb-4">
          <h1 className="font-display text-4xl font-bold">Teams</h1>
          <p className="text-sm text-text-muted">
            Browse all 10 franchises, overseas counts, and role balance. Tap a team to view its squad.
          </p>
        </div>

        {loading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-32 rounded-xl bg-surface-low animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {cards.map((c) => {
              const denom = Math.max(1, c.total);
              return (
                <Link
                  key={c.code}
                  href={`/leagues/${id}/pool?franchise=${c.code}`}
                  className="group overflow-hidden rounded-xl border border-outline-subtle bg-surface-lowest p-5 transition hover:border-outline-strong space-y-4 min-w-0"
                  style={{ borderTop: `3px solid ${c.accent}` }}
                >
                  <div className="flex items-center gap-3.5">
                    <FranchiseCrest code={c.code} size="lg" />
                    <div className="min-w-0">
                      <h2 className="font-display text-2xl font-bold leading-tight truncate">
                        {c.name}
                      </h2>
                      <p className="text-xs text-text-muted">
                        <span className="font-mono tabular-nums">{c.total}</span> players ·{" "}
                        <span className="font-mono tabular-nums">{c.overseas}</span> overseas
                      </p>
                    </div>
                  </div>

                  {/* Role mix bar */}
                  <div className="space-y-1.5">
                    <div className="flex h-2 w-full overflow-hidden rounded-full bg-surface-low">
                      <div style={{ width: `${(c.bat / denom) * 100}%` }} className="bg-sky-400" title={`Batters: ${c.bat}`} />
                      <div style={{ width: `${(c.wk / denom) * 100}%` }} className="bg-amber-400" title={`Keepers: ${c.wk}`} />
                      <div style={{ width: `${(c.ar / denom) * 100}%` }} className="bg-emerald-400" title={`All-rounders: ${c.ar}`} />
                      <div style={{ width: `${(c.bowl / denom) * 100}%` }} className="bg-rose-400" title={`Bowlers: ${c.bowl}`} />
                    </div>
                    <div className="flex justify-between text-[11px] text-text-dim font-mono tabular-nums">
                      <span>BAT {c.bat}</span>
                      <span>WK {c.wk}</span>
                      <span>AR {c.ar}</span>
                      <span>BOWL {c.bowl}</span>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
