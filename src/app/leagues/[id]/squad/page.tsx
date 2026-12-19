"use client";

import { useEffect, useState, use } from "react";
import Link from "next/link";
import { Lock, Star } from "lucide-react";
import { LeagueNav } from "@/components/LeagueNav";
import { ShareCardButton } from "@/components/ShareCardButton";
import { apiFetch, franchiseBadgeColor, formatCr } from "@/lib/api";

interface SquadPlayerRow {
  playerId: string;
  name: string;
  franchise: string;
  role: string;
  price: number | null;
  isMain11: boolean;
  basePoints: number;
  teamPoints: number;
  pointsPerCr: number;
}

export default function MySquadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [data, setData] = useState<{
    leagueStatus: string;
    team: {
      userId: string;
      teamName: string;
      budgetRemaining: number;
      squadCount: number;
      main11PlayerIds: string[];
      main11LockedAt: string | null;
    };
    players: SquadPlayerRow[];
  } | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [confirmLock, setConfirmLock] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function load() {
    const res = await apiFetch<{ ok: boolean } & NonNullable<typeof data>>(`/api/leagues/${id}/squad`);
    if (res.ok) {
      setData(res);
      setSelected(res.team.main11PlayerIds ?? []);
    }
  }

  useEffect(() => {
    load();
  }, [id]);

  async function togglePlayer(playerId: string) {
    if (data?.team.main11LockedAt) return;
    let next = [...selected];
    if (next.includes(playerId)) {
      next = next.filter((x) => x !== playerId);
    } else if (next.length < 11) {
      next.push(playerId);
    } else {
      setMsg("You can only pick 11 players for Main 11.");
      return;
    }
    setSelected(next);
    setMsg(null);
    await apiFetch(`/api/leagues/${id}/squad/main11`, {
      method: "PUT",
      body: JSON.stringify({ playerIds: next }),
    });
  }

  async function lockMain11() {
    setConfirmLock(false);
    const res = await apiFetch<{ ok: boolean; message?: string }>(`/api/leagues/${id}/squad/main11/lock`, {
      method: "POST",
    });
    if (res.ok) {
      setMsg("Main 11 locked! Your 2X multiplier is now permanent across all matches.");
      load();
    } else {
      setMsg(res.message ?? "Could not lock Main 11.");
    }
  }

  const locked = Boolean(data?.team.main11LockedAt);

  return (
    <div className="min-h-screen bg-bg pb-20 md:pb-10">
      <LeagueNav leagueId={id} leagueStatus={data?.leagueStatus} />
      <main className="mx-auto max-w-[1280px] px-4 py-6 md:px-6 space-y-6">
        {data && (
          <>
            <div className="card p-5 md:p-6 flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span className="badge bg-secondary/15 text-secondary">MY SQUAD</span>
                  {locked && <span className="badge bg-success-container text-green-300"><Lock className="h-3 w-3" /> MAIN 11 LOCKED</span>}
                </div>
                <h1 className="font-display text-4xl font-bold">{data.team.teamName}</h1>
                <p className="text-sm text-text-muted font-mono">
                  {data.team.squadCount} players · {formatCr(data.team.budgetRemaining)} left · Main 11: {selected.length}/11
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <ShareCardButton
                  imageUrl={`/api/share/team/${id}/${data.team.userId}`}
                  filename={`team-${id}.png`}
                  title={`${data.team.teamName} Summary`}
                  label="Share Team"
                />
                {!locked && (
                  <button
                    onClick={() => setConfirmLock(true)}
                    disabled={selected.length !== 11}
                    className="btn-primary"
                  >
                    <Lock className="h-4 w-4" /> Lock Main 11 ({selected.length}/11)
                  </button>
                )}
              </div>
            </div>

            {msg && <div className="rounded-md border border-secondary/40 bg-secondary/10 px-4 py-2.5 text-sm text-sky-200">{msg}</div>}

            <div className="card overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-surface-low text-xs uppercase text-text-dim">
                  <tr>
                    <th className="px-4 py-3">2X Main 11</th>
                    <th className="px-4 py-3">Player</th>
                    <th className="px-4 py-3">Role</th>
                    <th className="px-4 py-3 text-right">Price</th>
                    <th className="px-4 py-3 text-right">Base Pts</th>
                    <th className="px-4 py-3 text-right">Team Pts</th>
                    <th className="px-4 py-3 text-right">Pts / Cr</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-subtle">
                  {data.players.map((p) => {
                    const isPicked = selected.includes(p.playerId);
                    return (
                      <tr key={p.playerId} className={isPicked ? "bg-secondary/10" : "hover:bg-surface-low/50"}>
                        <td className="px-4 py-3">
                          <button
                            disabled={locked}
                            onClick={() => togglePlayer(p.playerId)}
                            className={`badge border min-h-[30px] px-3 ${
                              isPicked
                                ? "bg-secondary text-on-secondary border-secondary font-bold"
                                : "bg-surface-low text-text-dim border-outline-subtle"
                            }`}
                          >
                            <Star className="h-3 w-3" /> {isPicked ? "2X" : "1X"}
                          </button>
                        </td>
                        <td className="px-4 py-3">
                          <Link href={`/leagues/${id}/players/${p.playerId}`} className="font-semibold hover:text-secondary flex items-center gap-2">
                            {p.name}
                            <span className={`badge border ${franchiseBadgeColor(p.franchise)}`}>{p.franchise}</span>
                          </Link>
                        </td>
                        <td className="px-4 py-3 text-text-muted">{p.role}</td>
                        <td className="px-4 py-3 text-right font-mono">{formatCr(p.price)}</td>
                        <td className="px-4 py-3 text-right font-mono text-text-muted">{p.basePoints.toFixed(1)}</td>
                        <td className="px-4 py-3 text-right font-mono font-bold">
                          {(isPicked ? p.basePoints * 2 : p.basePoints).toFixed(1)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-tertiary">{p.pointsPerCr.toFixed(1)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </main>

      {confirmLock && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="card max-w-md w-full p-6 space-y-4">
            <h3 className="font-display text-3xl font-bold">Lock Main 11 Forever?</h3>
            <p className="text-sm text-text-muted">
              Once locked, your 11 double-points players cannot be edited for the entire season.
            </p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setConfirmLock(false)} className="btn-secondary">Cancel</button>
              <button onClick={lockMain11} className="btn-primary">Confirm & Lock</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
