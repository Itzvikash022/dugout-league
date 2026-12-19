"use client";

import { useEffect, useState, use } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Trophy, ArrowUp, ArrowDown, Minus, Gavel, Users, RefreshCw } from "lucide-react";
import { LeagueNav } from "@/components/LeagueNav";
import { ShareCardButton } from "@/components/ShareCardButton";
import { PendingState } from "@/components/ui/PendingState";
import { Avatar } from "@/components/ui/Avatar";
import { apiFetch, formatCr } from "@/lib/api";

interface StandingRow {
  rank: number;
  rankDelta: number;
  userId: string;
  teamName: string;
  teamColor: string;
  totalPoints: number;
  lastMatchPoints: number;
  gapToLeader: number;
  main11Points: number;
  totalWickets: number;
  squadCount: number;
  budgetRemaining: number;
  pointsPerCr: number;
}

export default function LeagueBoardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const [league, setLeague] = useState<{ name: string; status: string; code: string; rulesVersion: number } | null>(null);
  const [standings, setStandings] = useState<StandingRow[]>([]);
  const [pending, setPending] = useState<{ isPending: boolean; seasonStartDate: string }>({
    isPending: false,
    seasonStartDate: "2027-03-27",
  });
  const [meta, setMeta] = useState<{ matchCount: number; lastIngestedAt: string | null; rulesVersion: number }>({
    matchCount: 0,
    lastIngestedAt: null,
    rulesVersion: 1,
  });
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const [lg, st] = await Promise.all([
        apiFetch<{ ok: boolean; code?: string; league: typeof league }>(`/api/leagues/${id}`),
        apiFetch<{
          ok: boolean;
          code?: string;
          status?: string;
          season?: { dataStatus: string; seasonStartDate: string };
          standings: StandingRow[];
          matchCount: number;
          lastIngestedAt: string | null;
          rulesVersion: number;
        }>(`/api/leagues/${id}/standings`),
      ]);
      if (lg.code === "UNAUTHENTICATED" || lg.code === "FORBIDDEN" || st.code === "UNAUTHENTICATED" || st.code === "FORBIDDEN") {
        router.replace("/");
        return;
      }
      if (lg.ok) setLeague(lg.league);
      if (st.ok) {
        setStandings(st.standings ?? []);
        setPending({
          isPending: st.status === "pending" || st.season?.dataStatus === "PENDING",
          seasonStartDate: st.season?.seasonStartDate ?? "2027-03-27",
        });
        setMeta({ matchCount: st.matchCount, lastIngestedAt: st.lastIngestedAt, rulesVersion: st.rulesVersion });
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, [id]);

  return (
    <div className="min-h-screen bg-bg pb-20 md:pb-10">
      <LeagueNav leagueId={id} leagueName={league?.name} leagueStatus={league?.status} />

      <main className="mx-auto max-w-[1280px] px-4 py-6 md:px-6 space-y-6">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-outline-subtle pb-5">
          <div className="space-y-1">
            <h1 className="font-display text-4xl font-bold tracking-tight">
              {league?.name ?? "Leaderboard"}
            </h1>
            <p className="text-sm text-text-muted">
              {pending.isPending
                ? "Preview standings before the season begins"
                : `Rules v${meta.rulesVersion}, ${meta.matchCount} match(es) scored`}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <ShareCardButton
              imageUrl={`/api/share/leaderboard/${id}`}
              filename={`leaderboard-${id}.png`}
              title="Dugout League Standings"
              label="Share"
            />
            <button onClick={load} className="btn-secondary text-sm px-4">
              <RefreshCw className="h-4 w-4" /> Refresh
            </button>
            <Link href={`/leagues/${id}/auction`} className="btn-primary text-sm px-4">
              <Gavel className="h-4 w-4" /> Auction room
            </Link>
            <Link href={`/leagues/${id}/squad`} className="btn-sky text-sm px-4">
              <Users className="h-4 w-4" /> My squad
            </Link>
          </div>
        </div>

        {/* Pending State Banner when MATCH_DATA_ENABLED=false */}
        {pending.isPending && (
          <PendingState seasonStartDate={pending.seasonStartDate} />
        )}

        {/* Standings Table */}
        <section className="overflow-hidden rounded-xl border border-outline-subtle bg-surface-lowest">
          <div className="flex items-center justify-between border-b border-outline-subtle px-5 py-3.5">
            <h2 className="font-display text-2xl font-bold flex items-center gap-2">
              <Trophy className="h-5 w-5 text-tertiary" />
              {pending.isPending ? "Preview standings" : "Season standings"}
            </h2>
            {pending.isPending && (
              <span className="rounded-pill bg-tertiary/15 text-tertiary px-2.5 py-0.5 text-xs font-medium">
                All teams at 0 pts
              </span>
            )}
          </div>

          {loading ? (
            <div className="p-8 text-center text-text-muted">Loading standings...</div>
          ) : standings.length === 0 ? (
            <div className="p-8 text-center text-text-muted">
              No teams yet. Open the Lobby or Auction room to get started.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-surface-low text-xs text-text-dim">
                  <tr>
                    <th className="px-5 py-3 font-medium">Rank</th>
                    <th className="px-4 py-3 font-medium">Team</th>
                    <th className="px-4 py-3 text-right font-medium">Points</th>
                    <th className="px-4 py-3 text-right font-medium hidden sm:table-cell">Last match</th>
                    <th className="px-4 py-3 text-right font-medium hidden md:table-cell">Gap</th>
                    <th className="px-4 py-3 text-right font-medium">Squad</th>
                    <th className="px-5 py-3 text-right font-medium">Purse left</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-subtle">
                  {standings.map((row) => (
                    <tr key={row.userId} className="hover:bg-surface-low/60 transition">
                      <td className="px-5 py-3.5 font-mono font-bold tabular-nums">
                        <div className="flex items-center gap-2">
                          <span className={row.rank === 1 && !pending.isPending ? "text-tertiary" : "text-text-muted"}>
                            #{row.rank}
                          </span>
                          {!pending.isPending &&
                            (row.rankDelta > 0 ? (
                              <span className="text-success flex items-center text-xs"><ArrowUp className="h-3 w-3" />{row.rankDelta}</span>
                            ) : row.rankDelta < 0 ? (
                              <span className="text-primary flex items-center text-xs"><ArrowDown className="h-3 w-3" />{Math.abs(row.rankDelta)}</span>
                            ) : (
                              <Minus className="h-3 w-3 text-text-dim" />
                            ))}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <Link href={`/leagues/${id}/teams/${row.userId}`} className="flex items-center gap-2.5 hover:text-secondary">
                          <Avatar name={row.teamName} color={row.teamColor} size="sm" />
                          <span className="font-semibold">{row.teamName}</span>
                        </Link>
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono font-bold tabular-nums">
                        {row.totalPoints.toFixed(1)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-secondary tabular-nums hidden sm:table-cell">
                        {pending.isPending ? "—" : `+${row.lastMatchPoints.toFixed(1)}`}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-text-dim tabular-nums hidden md:table-cell">
                        {pending.isPending || row.gapToLeader === 0 ? "—" : `-${row.gapToLeader.toFixed(1)}`}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-text-muted tabular-nums">
                        {row.squadCount}
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono text-text-muted tabular-nums">
                        {formatCr(row.budgetRemaining)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
