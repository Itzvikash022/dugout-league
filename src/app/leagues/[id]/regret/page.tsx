"use client";

import { useEffect, useState, use } from "react";
import { Flame, Trophy, Swords, BarChart3 } from "lucide-react";
import { LeagueNav } from "@/components/LeagueNav";
import { ShareCardButton } from "@/components/ShareCardButton";
import { apiFetch, franchiseBadgeColor, formatCr } from "@/lib/api";

export default function RegretPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [tab, setTab] = useState<"regret" | "h2h" | "charts" | "recap">("regret");
  const [regret, setRegret] = useState<{
    unownedPlayers: Array<{ playerId: string; name: string; franchise: string; role: string; basePoints: number }>;
    myFlops: Array<{ playerId: string; name: string; franchise: string; price: number; basePoints: number; pointsPerCr: number }>;
    standings: Array<{
      userId: string;
      teamName: string;
      teamColor: string;
      totalPoints: number;
      perMatch: Array<{ date: string; cumulativePoints: number }>;
      categoryPoints: { batting: number; bowling: number; fielding: number; general: number };
    }>;
  } | null>(null);
  const [recap, setRecap] = useState<{
    champion?: { teamName: string; totalPoints: number } | null;
    mvp?: { name: string; basePoints: number } | null;
    bestBargain?: { name: string; pointsPerCr: number } | null;
    biggestFlop?: { name: string; pointsPerCr: number } | null;
    biggestSpender?: { teamName: string; budgetSpent: number } | null;
  } | null>(null);
  const [teamA, setTeamA] = useState("");
  const [teamB, setTeamB] = useState("");

  useEffect(() => {
    apiFetch<{ ok: boolean } & NonNullable<typeof regret>>(`/api/leagues/${id}/regret`).then((r) => {
      if (r.ok) {
        setRegret(r);
        if (r.standings[0]) setTeamA(r.standings[0].userId);
        if (r.standings[1]) setTeamB(r.standings[1].userId);
      }
    });
    apiFetch<{ ok: boolean } & NonNullable<typeof recap>>(`/api/leagues/${id}/recap`).then((r) => {
      if (r.ok) setRecap(r);
    });
  }, [id]);

  const stA = regret?.standings.find((t) => t.userId === teamA);
  const stB = regret?.standings.find((t) => t.userId === teamB);

  const maxPts = Math.max(
    1,
    ...(regret?.standings.flatMap((s) => s.perMatch.map((p) => p.cumulativePoints)) ?? [1])
  );
  const matchLen = regret?.standings[0]?.perMatch.length ?? 0;

  return (
    <div className="min-h-screen bg-bg pb-20 md:pb-10">
      <LeagueNav leagueId={id} />
      <main className="mx-auto max-w-[1280px] px-4 py-6 md:px-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-display text-4xl font-bold">Regret, H2H & Insights</h1>
          <div className="flex flex-wrap gap-2">
            {[
              { key: "regret", label: "Regret View", icon: Flame },
              { key: "h2h", label: "Head-to-Head", icon: Swords },
              { key: "charts", label: "Points Race", icon: BarChart3 },
              { key: "recap", label: "Season Recap", icon: Trophy },
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.key}
                  onClick={() => setTab(t.key as typeof tab)}
                  className={tab === t.key ? "btn-primary text-xs px-4 py-2 min-h-[38px]" : "btn-secondary text-xs px-4 py-2 min-h-[38px]"}
                >
                  <Icon className="h-3.5 w-3.5" /> {t.label}
                </button>
              );
            })}
          </div>
        </div>

        {tab === "regret" && regret && (
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="card p-5 space-y-3">
              <h2 className="font-display text-2xl font-bold text-primary">Unowned Stars (Who Got Away)</h2>
              <div className="divide-y divide-outline-subtle">
                {regret.unownedPlayers.map((p) => (
                  <div key={p.playerId} className="flex items-center justify-between py-2.5 text-sm">
                    <div className="flex items-center gap-2">
                      <span className={`badge border ${franchiseBadgeColor(p.franchise)}`}>{p.franchise}</span>
                      <span className="font-semibold">{p.name}</span>
                    </div>
                    <span className="font-mono font-bold text-tertiary">{p.basePoints.toFixed(1)} pts</span>
                  </div>
                ))}
                {regret.unownedPlayers.length === 0 && (
                  <p className="py-6 text-sm text-text-dim">No unowned players with points yet.</p>
                )}
              </div>
            </div>

            <div className="card p-5 space-y-3">
              <h2 className="font-display text-2xl font-bold">My Costliest Underperformers</h2>
              <div className="divide-y divide-outline-subtle">
                {regret.myFlops.map((p) => (
                  <div key={p.playerId} className="flex items-center justify-between py-2.5 text-sm">
                    <div>
                      <div className="font-semibold">{p.name}</div>
                      <div className="text-xs text-text-dim font-mono">{formatCr(p.price)} · {p.basePoints.toFixed(1)} pts</div>
                    </div>
                    <span className="font-mono text-primary font-semibold">{p.pointsPerCr.toFixed(1)} pts/Cr</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === "h2h" && regret && (
          <div className="card p-6 space-y-5">
            <div className="flex flex-wrap gap-3">
              <select className="input-field w-auto" value={teamA} onChange={(e) => setTeamA(e.target.value)}>
                {regret.standings.map((s) => <option key={s.userId} value={s.userId}>{s.teamName}</option>)}
              </select>
              <span className="self-center font-display text-xl text-text-dim">VS</span>
              <select className="input-field w-auto" value={teamB} onChange={(e) => setTeamB(e.target.value)}>
                {regret.standings.map((s) => <option key={s.userId} value={s.userId}>{s.teamName}</option>)}
              </select>
            </div>
            {stA && stB && (
              <div className="grid grid-cols-3 gap-4 text-center">
                {[
                  { label: "Total Pts", a: stA.totalPoints, b: stB.totalPoints },
                  { label: "Batting", a: stA.categoryPoints.batting, b: stB.categoryPoints.batting },
                  { label: "Bowling", a: stA.categoryPoints.bowling, b: stB.categoryPoints.bowling },
                  { label: "Fielding", a: stA.categoryPoints.fielding, b: stB.categoryPoints.fielding },
                  { label: "General", a: stA.categoryPoints.general, b: stB.categoryPoints.general },
                ].map((row) => (
                  <div key={row.label} className="col-span-3 grid grid-cols-3 items-center rounded-md bg-surface-low px-4 py-3">
                    <span className={`font-mono text-lg font-bold ${row.a >= row.b ? "text-success" : "text-text-muted"}`}>
                      {row.a.toFixed(1)}
                    </span>
                    <span className="text-xs uppercase tracking-wider text-text-dim">{row.label}</span>
                    <span className={`font-mono text-lg font-bold ${row.b >= row.a ? "text-success" : "text-text-muted"}`}>
                      {row.b.toFixed(1)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === "charts" && regret && (
          <div className="card p-6 space-y-4">
            <h2 className="font-display text-2xl font-bold">Cumulative Points Race</h2>
            {matchLen > 0 ? (
              <svg viewBox="0 0 700 260" className="w-full h-auto bg-surface-low rounded-md p-2">
                {regret.standings.map((t) => {
                  const pts = t.perMatch
                    .map((p, i) => {
                      const x = 30 + (matchLen === 1 ? 320 : (i / (matchLen - 1)) * 640);
                      const y = 230 - (p.cumulativePoints / maxPts) * 200;
                      return `${x},${y}`;
                    })
                    .join(" ");
                  return <polyline key={t.userId} fill="none" stroke={t.teamColor} strokeWidth="3" points={pts} />;
                })}
              </svg>
            ) : (
              <p className="text-sm text-text-dim">No match data yet to plot.</p>
            )}
            <div className="flex flex-wrap gap-3">
              {regret.standings.map((t) => (
                <span key={t.userId} className="inline-flex items-center gap-1.5 text-xs">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: t.teamColor }} />
                  {t.teamName} ({t.totalPoints.toFixed(1)})
                </span>
              ))}
            </div>
          </div>
        )}

        {tab === "recap" && recap && (
          <div className="space-y-4">
            <div className="flex justify-end">
              <ShareCardButton
                imageUrl={`/api/share/recap/${id}`}
                filename={`recap-${id}.png`}
                title="Dugout League Season Recap"
                label="Share Recap Card"
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[
              { label: "Champion", val: recap.champion?.teamName ?? "TBD", sub: recap.champion ? `${recap.champion.totalPoints.toFixed(1)} pts` : "" },
              { label: "Season MVP", val: recap.mvp?.name ?? "TBD", sub: recap.mvp ? `${recap.mvp.basePoints.toFixed(1)} base pts` : "" },
              { label: "Best Bargain", val: recap.bestBargain?.name ?? "TBD", sub: recap.bestBargain ? `${recap.bestBargain.pointsPerCr.toFixed(1)} pts/Cr` : "" },
              { label: "Biggest Flop", val: recap.biggestFlop?.name ?? "TBD", sub: recap.biggestFlop ? `${recap.biggestFlop.pointsPerCr.toFixed(1)} pts/Cr` : "" },
              { label: "Biggest Spender", val: recap.biggestSpender?.teamName ?? "TBD", sub: recap.biggestSpender ? formatCr(recap.biggestSpender.budgetSpent) : "" },
            ].map((c) => (
              <div key={c.label} className="card p-5 space-y-1">
                <div className="text-xs uppercase tracking-wider text-text-dim">{c.label}</div>
                <div className="font-display text-3xl font-bold text-tertiary">{c.val}</div>
                <div className="font-mono text-xs text-text-muted">{c.sub}</div>
              </div>
            ))}
          </div>
          </div>
        )}
      </main>
    </div>
  );
}
