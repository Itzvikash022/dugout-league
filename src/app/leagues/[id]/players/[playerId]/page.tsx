"use client";

import { useEffect, useState, use } from "react";
import { LeagueNav } from "@/components/LeagueNav";
import { apiFetch, franchiseBadgeColor, formatCr, roleImage } from "@/lib/api";

export default function PlayerDetailPage({ params }: { params: Promise<{ id: string; playerId: string }> }) {
  const { id, playerId } = use(params);
  const [data, setData] = useState<{
    player: {
      name: string;
      franchise: string;
      role: string;
      ownerTeamName: string | null;
      price: number | null;
      isMain11: boolean;
      basePoints: number;
      teamPoints: number;
      runs: number;
      wickets: number;
      catches: number;
      perMatch: Array<{ matchId: string; date: string; basePoints: number; breakdown: Record<string, number> }>;
    };
  } | null>(null);

  useEffect(() => {
    apiFetch<{ ok: boolean } & NonNullable<typeof data>>(`/api/leagues/${id}/players/${playerId}`).then((r) => {
      if (r.ok) setData(r);
    });
  }, [id, playerId]);

  const p = data?.player;

  return (
    <div className="min-h-screen bg-bg pb-20 md:pb-10">
      <LeagueNav leagueId={id} />
      <main className="mx-auto max-w-[1280px] px-4 py-6 md:px-6 space-y-6">
        {p && (
          <>
            <div className="card p-6 flex flex-wrap items-center gap-5">
              <img src={roleImage(p.role)} alt={p.name} className="h-24 w-24 rounded-lg object-cover border border-outline-subtle" />
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className={`badge border ${franchiseBadgeColor(p.franchise)}`}>{p.franchise}</span>
                  <span className="badge bg-surface-mid text-text-muted">{p.role}</span>
                  {p.isMain11 && <span className="badge bg-secondary text-on-secondary">2X MAIN 11</span>}
                </div>
                <h1 className="font-display text-4xl font-bold">{p.name}</h1>
                <p className="text-sm text-text-muted">
                  Owner: <strong>{p.ownerTeamName ?? "Unowned (Regret View)"}</strong>
                  {p.price ? ` · ${formatCr(p.price)}` : ""}
                </p>
              </div>
              <div className="ml-auto grid grid-cols-3 gap-4 text-center">
                <div className="rounded-md bg-surface-low px-4 py-2.5">
                  <div className="font-mono text-2xl font-bold text-secondary">{p.basePoints.toFixed(1)}</div>
                  <div className="text-[11px] text-text-dim">Base Pts</div>
                </div>
                <div className="rounded-md bg-surface-low px-4 py-2.5">
                  <div className="font-mono text-2xl font-bold text-text-main">{p.runs}</div>
                  <div className="text-[11px] text-text-dim">Runs</div>
                </div>
                <div className="rounded-md bg-surface-low px-4 py-2.5">
                  <div className="font-mono text-2xl font-bold text-primary">{p.wickets}</div>
                  <div className="text-[11px] text-text-dim">Wickets</div>
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <h2 className="font-display text-2xl font-bold">Match-by-Match Breakdown</h2>
              {p.perMatch.map((pm) => (
                <div key={pm.matchId} className="card p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-sm text-text-muted">{pm.date} · Match {pm.matchId}</span>
                    <span className="font-mono font-bold text-secondary">{pm.basePoints.toFixed(1)} pts</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {Object.entries(pm.breakdown).map(([k, v]) => (
                      <span key={k} className="badge bg-surface-low border border-outline-subtle font-mono">
                        {k}: <strong className={v >= 0 ? "text-success" : "text-primary"}>{v >= 0 ? `+${v}` : v}</strong>
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
