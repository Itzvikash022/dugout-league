"use client";

import { useEffect, useState, use } from "react";
import Link from "next/link";
import { CalendarDays, ArrowRight } from "lucide-react";
import { LeagueNav } from "@/components/LeagueNav";
import { apiFetch, franchiseBadgeColor } from "@/lib/api";

interface MatchItem {
  _id: string;
  date: string;
  venue: string;
  teams: [string, string];
  outcome: { winner?: string; result?: string };
  topScorers: Array<{ playerId: string; name: string; franchise: string; ownerTeamName: string | null; points: number }>;
}

export default function MatchesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [matches, setMatches] = useState<MatchItem[]>([]);
  const [lastSync, setLastSync] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ ok: boolean; matches: MatchItem[]; lastIngestedAt: string | null }>(`/api/leagues/${id}/matches`).then((r) => {
      if (r.ok) {
        setMatches(r.matches);
        setLastSync(r.lastIngestedAt);
      }
    });
  }, [id]);

  return (
    <div className="min-h-screen bg-bg pb-20 md:pb-10">
      <LeagueNav leagueId={id} />
      <main className="mx-auto max-w-[1280px] px-4 py-6 md:px-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="font-display text-4xl font-bold flex items-center gap-2">
              <CalendarDays className="h-7 w-7 text-secondary" /> Match Day Feed
            </h1>
            <p className="text-xs text-text-dim">
              Updated after the match · Last sync: {lastSync ? new Date(lastSync).toLocaleString() : "Local/sample data"}
            </p>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          {matches.map((m) => (
            <Link key={m._id} href={`/leagues/${id}/matches/${m._id}`} className="card p-5 hover:border-secondary transition space-y-3">
              <div className="flex items-center justify-between text-xs text-text-dim">
                <span className="font-mono">{m.date}</span>
                <span className="truncate max-w-[200px]">{m.venue}</span>
              </div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className={`badge border text-sm ${franchiseBadgeColor(m.teams[0])}`}>{m.teams[0]}</span>
                  <span className="text-xs text-text-dim">vs</span>
                  <span className={`badge border text-sm ${franchiseBadgeColor(m.teams[1])}`}>{m.teams[1]}</span>
                </div>
                <span className="badge bg-success-container text-green-300">
                  {m.outcome.winner ? `${m.outcome.winner} WON` : m.outcome.result ?? "FINAL"}
                </span>
              </div>
              {m.topScorers.length > 0 && (
                <div className="border-t border-outline-subtle pt-2.5 space-y-1">
                  {m.topScorers.map((ts) => (
                    <div key={ts.playerId} className="flex items-center justify-between text-xs">
                      <span>
                        <strong>{ts.name}</strong> <span className="text-text-dim">({ts.ownerTeamName ?? "Unowned"})</span>
                      </span>
                      <span className="font-mono font-bold text-secondary">{ts.points.toFixed(1)} pts</span>
                    </div>
                  ))}
                </div>
              )}
              <div className="flex items-center gap-1 text-xs font-semibold text-primary">
                Full scorecard & banter <ArrowRight className="h-3.5 w-3.5" />
              </div>
            </Link>
          ))}
        </div>
      </main>
    </div>
  );
}
