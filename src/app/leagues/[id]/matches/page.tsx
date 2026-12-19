"use client";

import { useEffect, useState, use } from "react";
import Link from "next/link";
import { CalendarDays } from "lucide-react";
import { LeagueNav } from "@/components/LeagueNav";
import { PendingState } from "@/components/ui/PendingState";
import { apiFetch } from "@/lib/api";

interface MatchItem {
  _id: string;
  date: string;
  venue: string;
  teams: [string, string];
  outcome: { winner?: string };
  topScorers: Array<{ playerId: string; name: string; franchise: string; ownerTeamName: string; points: number }>;
}

export default function MatchesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [matches, setMatches] = useState<MatchItem[]>([]);
  const [pending, setPending] = useState<{ isPending: boolean; seasonStartDate: string }>({
    isPending: false,
    seasonStartDate: "2027-03-27",
  });
  const [lastSync, setLastSync] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<{
      ok: boolean;
      status?: string;
      season?: { dataStatus: string; seasonStartDate: string };
      matches: MatchItem[];
      lastIngestedAt: string | null;
    }>(`/api/leagues/${id}/matches`)
      .then((res) => {
        if (res.ok) {
          setMatches(res.matches ?? []);
          setLastSync(res.lastIngestedAt);
          setPending({
            isPending: res.status === "pending" || res.season?.dataStatus === "PENDING",
            seasonStartDate: res.season?.seasonStartDate ?? "2027-03-27",
          });
        }
      })
      .finally(() => setLoading(false));
  }, [id]);

  return (
    <div className="min-h-screen bg-bg pb-20 md:pb-10">
      <LeagueNav leagueId={id} />
      <main className="mx-auto max-w-[1280px] px-4 py-6 md:px-6 space-y-6">
        <div className="border-b border-outline-subtle pb-4">
          <h1 className="font-display text-4xl font-bold flex items-center gap-2">
            <CalendarDays className="h-7 w-7 text-secondary" /> Match day feed
          </h1>
          <p className="text-sm text-text-muted">
            {pending.isPending
              ? "Match scorecards and fantasy breakdowns unlock when the season starts."
              : `Last sync: ${lastSync ? new Date(lastSync).toLocaleString() : "Not synced yet"}`}
          </p>
        </div>

        {pending.isPending ? (
          <PendingState
            title="No live matches yet"
            seasonStartDate={pending.seasonStartDate}
            unlocks={["Team-wise scorecards", "Match banter", "Top scorers per match"]}
          />
        ) : loading ? (
          <div className="p-8 text-center text-text-muted">Loading matches...</div>
        ) : matches.length === 0 ? (
          <div className="rounded-xl border border-outline-subtle bg-surface-lowest p-8 text-center text-text-muted">
            No matches ingested yet. Run sync from Admin when ready.
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {matches.map((m) => (
              <Link
                key={m._id}
                href={`/leagues/${id}/matches/${m._id}`}
                className="rounded-xl border border-outline-subtle bg-surface-lowest p-5 hover:border-secondary transition space-y-3"
              >
                <div className="flex items-center justify-between text-xs text-text-dim">
                  <span className="font-mono">{m.date}</span>
                  <span className="truncate max-w-[200px]">{m.venue}</span>
                </div>
                <div className="flex items-center justify-between">
                  <div className="font-display text-2xl font-bold">
                    {m.teams[0]} vs {m.teams[1]}
                  </div>
                  {m.outcome.winner && (
                    <span className="rounded-pill bg-success-container text-green-300 px-2.5 py-0.5 text-xs font-medium">
                      {m.outcome.winner} won
                    </span>
                  )}
                </div>
                <div className="space-y-1 border-t border-outline-subtle pt-3 text-sm">
                  {m.topScorers.map((s) => (
                    <div key={s.playerId} className="flex justify-between">
                      <span>
                        <span className="font-semibold">{s.name}</span>{" "}
                        <span className="text-xs text-text-dim">({s.ownerTeamName})</span>
                      </span>
                      <span className="font-mono font-bold text-secondary tabular-nums">{s.points.toFixed(1)} pts</span>
                    </div>
                  ))}
                </div>
              </Link>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
