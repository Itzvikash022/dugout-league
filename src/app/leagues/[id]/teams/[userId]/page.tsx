"use client";

import { useEffect, useState, use } from "react";
import Link from "next/link";
import { Lock, EyeOff } from "lucide-react";
import { LeagueNav } from "@/components/LeagueNav";
import { apiFetch, franchiseBadgeColor, formatCr } from "@/lib/api";

export default function OtherTeamPage({ params }: { params: Promise<{ id: string; userId: string }> }) {
  const { id, userId } = use(params);
  const [data, setData] = useState<{
    hideMain11: boolean;
    team: { teamName: string; managerName: string; budgetRemaining: number; squadCount: number; main11LockedAt: string | null };
    players: Array<{ playerId: string; name: string; franchise: string; role: string; price: number | null; isMain11: boolean; basePoints: number; teamPoints: number }>;
  } | null>(null);

  useEffect(() => {
    apiFetch<{ ok: boolean } & NonNullable<typeof data>>(`/api/leagues/${id}/teams/${userId}`).then((r) => {
      if (r.ok) setData(r);
    });
  }, [id, userId]);

  return (
    <div className="min-h-screen bg-bg pb-20 md:pb-10">
      <LeagueNav leagueId={id} />
      <main className="mx-auto max-w-[1280px] px-4 py-6 md:px-6 space-y-6">
        {data && (
          <>
            <div className="card p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="font-display text-4xl font-bold">{data.team.teamName}</h1>
                <p className="text-sm text-text-muted">
                  Manager: {data.team.managerName} · {data.team.squadCount} players · {formatCr(data.team.budgetRemaining)} left
                </p>
              </div>
              {data.hideMain11 ? (
                <span className="badge bg-surface-mid text-text-muted"><EyeOff className="h-3.5 w-3.5" /> Main 11 Hidden Until Lock</span>
              ) : data.team.main11LockedAt ? (
                <span className="badge bg-success-container text-green-300"><Lock className="h-3.5 w-3.5" /> Main 11 Locked</span>
              ) : null}
            </div>

            <div className="card overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-surface-low text-xs uppercase text-text-dim">
                  <tr>
                    <th className="px-4 py-3">Player</th>
                    <th className="px-4 py-3">Role</th>
                    <th className="px-4 py-3 text-right">Price</th>
                    <th className="px-4 py-3 text-right">Base Pts</th>
                    <th className="px-4 py-3 text-right">Team Pts</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-subtle">
                  {data.players.map((p) => (
                    <tr key={p.playerId}>
                      <td className="px-4 py-3">
                        <Link href={`/leagues/${id}/players/${p.playerId}`} className="font-semibold hover:text-secondary flex items-center gap-2">
                          {p.name}
                          <span className={`badge border ${franchiseBadgeColor(p.franchise)}`}>{p.franchise}</span>
                          {p.isMain11 && <span className="badge bg-secondary text-on-secondary">2X</span>}
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-text-muted">{p.role}</td>
                      <td className="px-4 py-3 text-right font-mono">{formatCr(p.price)}</td>
                      <td className="px-4 py-3 text-right font-mono text-text-muted">{p.basePoints.toFixed(1)}</td>
                      <td className="px-4 py-3 text-right font-mono font-bold">{p.teamPoints.toFixed(1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
