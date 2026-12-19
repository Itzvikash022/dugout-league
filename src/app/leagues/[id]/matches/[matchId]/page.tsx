"use client";

import { useEffect, useState, use } from "react";
import Link from "next/link";
import { MessageSquare, Send } from "lucide-react";
import { LeagueNav } from "@/components/LeagueNav";
import { apiFetch } from "@/lib/api";

export default function MatchDetailPage({ params }: { params: Promise<{ id: string; matchId: string }> }) {
  const { id, matchId } = use(params);
  const [data, setData] = useState<{
    match: { _id: string; date: string; venue: string; teams: [string, string]; outcome: { winner?: string } };
    rows: Array<{
      cricsheetPlayerId: string;
      leaguePlayerId: string | null;
      name: string;
      team: string;
      runs: number;
      balls: number;
      wickets: number;
      catches: number;
      ownerTeamName: string;
      basePoints: number;
    }>;
    comments: Array<{ _id: string; userName: string; text: string; at: string }>;
  } | null>(null);
  const [comment, setComment] = useState("");

  async function load() {
    const res = await apiFetch<{ ok: boolean } & NonNullable<typeof data>>(`/api/leagues/${id}/matches/${matchId}`);
    if (res.ok) setData(res);
  }

  useEffect(() => {
    load();
  }, [id, matchId]);

  async function postComment(e: React.FormEvent) {
    e.preventDefault();
    if (!comment.trim()) return;
    await apiFetch(`/api/leagues/${id}/matches/${matchId}/comments`, {
      method: "POST",
      body: JSON.stringify({ text: comment }),
    });
    setComment("");
    load();
  }

  return (
    <div className="min-h-screen bg-bg pb-20 md:pb-10">
      <LeagueNav leagueId={id} />
      <main className="mx-auto max-w-[1280px] px-4 py-6 md:px-6 space-y-6">
        {data && (
          <>
            <div className="card p-5">
              <div className="text-xs font-mono text-text-dim">{data.match.date} · {data.match.venue}</div>
              <h1 className="font-display text-4xl font-bold mt-1">
                {data.match.teams[0]} vs {data.match.teams[1]}
              </h1>
              {data.match.outcome.winner && (
                <span className="badge bg-success-container text-green-300 mt-2">{data.match.outcome.winner} WON</span>
              )}
            </div>

            <div className="card overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-surface-low text-xs uppercase text-text-dim">
                  <tr>
                    <th className="px-4 py-3">Player</th>
                    <th className="px-4 py-3">Owner</th>
                    <th className="px-4 py-3 text-right">R(B)</th>
                    <th className="px-4 py-3 text-right">Wkts</th>
                    <th className="px-4 py-3 text-right">C</th>
                    <th className="px-4 py-3 text-right">Pts</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-subtle">
                  {data.rows.map((r) => (
                    <tr key={r.cricsheetPlayerId}>
                      <td className="px-4 py-2.5 font-semibold">
                        {r.leaguePlayerId ? (
                          <Link href={`/leagues/${id}/players/${r.leaguePlayerId}`} className="hover:text-secondary">
                            {r.name}
                          </Link>
                        ) : (
                          r.name
                        )}{" "}
                        <span className="text-xs text-text-dim">{r.team}</span>
                      </td>
                      <td className="px-4 py-2.5 text-text-muted">{r.ownerTeamName}</td>
                      <td className="px-4 py-2.5 text-right font-mono">{r.runs}({r.balls})</td>
                      <td className="px-4 py-2.5 text-right font-mono">{r.wickets}</td>
                      <td className="px-4 py-2.5 text-right font-mono">{r.catches}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold text-secondary">{r.basePoints.toFixed(1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="card p-5 space-y-4">
              <h2 className="font-display text-2xl font-bold flex items-center gap-2">
                <MessageSquare className="h-5 w-5 text-secondary" /> Match Banter
              </h2>
              <div className="space-y-2">
                {data.comments.map((c) => (
                  <div key={c._id} className="rounded-md bg-surface-low px-3.5 py-2 text-sm">
                    <span className="font-semibold text-secondary">{c.userName}: </span>
                    <span>{c.text}</span>
                  </div>
                ))}
              </div>
              <form onSubmit={postComment} className="flex gap-2">
                <input
                  className="input-field"
                  placeholder="Drop match reaction or trash talk..."
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                />
                <button type="submit" className="btn-primary px-4"><Send className="h-4 w-4" /></button>
              </form>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
