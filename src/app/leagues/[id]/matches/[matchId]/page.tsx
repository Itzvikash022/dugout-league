"use client";

import { useEffect, useMemo, useState, use } from "react";
import Link from "next/link";
import { MessageSquare, Send } from "lucide-react";
import { LeagueNav } from "@/components/LeagueNav";
import { apiFetch, franchiseBadgeColor } from "@/lib/api";

interface MatchRow {
  cricsheetPlayerId: string;
  leaguePlayerId: string | null;
  name: string;
  team: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  dismissed: boolean;
  dismissalKind?: string;
  wickets: number;
  legalBalls: number;
  runsConceded: number;
  maidens: number;
  wides: number;
  noBalls: number;
  catches: number;
  stumpings: number;
  runOuts: number;
  ownerTeamName: string;
  basePoints: number;
}

interface MatchDetailResp {
  match: {
    _id: string;
    date: string;
    venue: string;
    matchNumber?: string;
    stage?: string;
    teams: [string, string];
    outcome: {
      winner?: string;
      result?: string;
      by?: { runs?: number; wickets?: number };
    };
  };
  rows: MatchRow[];
  comments: Array<{ _id: string; userName: string; text: string; at: string }>;
}

function formatOvers(legalBalls: number): string {
  const full = Math.floor(legalBalls / 6);
  const rem = legalBalls % 6;
  return `${full}.${rem}`;
}

function formatResultText(outcome: MatchDetailResp["match"]["outcome"]): string {
  if (!outcome.winner) return outcome.result ?? "Result unavailable";
  if (outcome.by?.runs) return `by ${outcome.by.runs} run${outcome.by.runs === 1 ? "" : "s"}`;
  if (outcome.by?.wickets) return `by ${outcome.by.wickets} wicket${outcome.by.wickets === 1 ? "" : "s"}`;
  return "";
}

export default function MatchDetailPage({ params }: { params: Promise<{ id: string; matchId: string }> }) {
  const { id, matchId } = use(params);
  const [data, setData] = useState<MatchDetailResp | null>(null);
  const [activeTeam, setActiveTeam] = useState<string>("");
  const [comment, setComment] = useState("");

  async function load() {
    const res = await apiFetch<{ ok: boolean } & MatchDetailResp>(`/api/leagues/${id}/matches/${matchId}`);
    if (res.ok) {
      setData(res);
      setActiveTeam((prev) => prev || res.match.teams[0] || "");
    }
  }

  useEffect(() => {
    load();
  }, [id, matchId]);

  const teamStats = useMemo(() => {
    if (!data) return [];
    return data.match.teams.map((team) => {
      const opposing = data.match.teams.find((t) => t !== team) ?? "";
      const batters = data.rows
        .filter((r) => r.team === team && (r.balls > 0 || r.runs > 0 || r.dismissed))
        .sort((a, b) => b.runs - a.runs || a.name.localeCompare(b.name));
      const bowlers = data.rows
        .filter((r) => r.team === opposing && r.legalBalls > 0)
        .sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded);
      const fielders = data.rows
        .filter((r) => r.team === opposing && (r.catches > 0 || r.stumpings > 0 || r.runOuts > 0));

      const wides = bowlers.reduce((acc, b) => acc + (b.wides ?? 0), 0);
      const noBalls = bowlers.reduce((acc, b) => acc + (b.noBalls ?? 0), 0);
      const totalRuns = batters.reduce((acc, b) => acc + b.runs, 0) + wides + noBalls;
      const totalWickets = batters.filter((b) => b.dismissed).length;
      const totalLegalBalls = bowlers.reduce((acc, b) => acc + b.legalBalls, 0);

      return {
        team,
        opposing,
        batters,
        bowlers,
        fielders,
        wides,
        noBalls,
        totalRuns,
        totalWickets,
        oversText: formatOvers(totalLegalBalls),
      };
    });
  }, [data]);

  const selected = teamStats.find((t) => t.team === activeTeam) ?? teamStats[0] ?? null;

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
      <main className="mx-auto max-w-[1040px] px-4 py-6 md:px-6 space-y-5">
        {data && (
          <>
            {/* Match Summary Header Card */}
            <div className="card p-5 md:p-6">
              <div className="text-xs font-mono text-text-dim mb-4">
                {data.match.matchNumber ? `Match ${data.match.matchNumber} · ` : ""}
                {data.match.stage ? `${data.match.stage} · ` : ""}
                {data.match.date} · {data.match.venue}
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-3 flex-1">
                  {teamStats.map((t) => {
                    const isWinner = data.match.outcome.winner === t.team;
                    return (
                      <div key={t.team} className="flex items-center gap-3">
                        <span className={`badge border min-w-[58px] justify-center font-bold ${franchiseBadgeColor(t.team)}`}>
                          {t.team}
                        </span>
                        <span className={`font-mono text-2xl font-bold tabular-nums ${isWinner ? "text-text-main" : "text-text-muted"}`}>
                          {t.totalRuns}-{t.totalWickets}
                        </span>
                        <span className="font-mono text-sm text-text-dim tabular-nums">({t.oversText})</span>
                      </div>
                    );
                  })}
                </div>

                <div className="sm:border-l sm:border-outline-subtle sm:pl-6 sm:text-right">
                  {data.match.outcome.winner ? (
                    <>
                      <div className="font-display text-3xl font-bold text-secondary">
                        {data.match.outcome.winner} won
                      </div>
                      <div className="text-sm text-text-muted">{formatResultText(data.match.outcome)}</div>
                    </>
                  ) : (
                    <div className="text-sm text-text-muted">{formatResultText(data.match.outcome)}</div>
                  )}
                </div>
              </div>
            </div>

            {/* Innings / Team Tabs */}
            <div className="flex flex-wrap gap-2">
              {teamStats.map((t) => {
                const isActive = t.team === selected?.team;
                return (
                  <button
                    key={t.team}
                    type="button"
                    onClick={() => setActiveTeam(t.team)}
                    className={`rounded-md border px-4 py-2 font-mono text-sm font-semibold transition ${
                      isActive
                        ? "border-secondary bg-secondary/20 text-secondary"
                        : "border-outline-subtle bg-surface-low text-text-muted hover:border-outline-strong"
                    }`}
                  >
                    {t.team} <span className="tabular-nums">{t.totalRuns}-{t.totalWickets}</span>{" "}
                    <span className="text-xs opacity-80">({t.oversText})</span>
                  </button>
                );
              })}
            </div>

            {/* Selected Team Scorecard */}
            {selected && (
              <div className="space-y-5">
                {/* BATTING Table */}
                <section className="card overflow-hidden">
                  <div className="bg-surface-low px-4 py-2.5 border-b border-outline-subtle flex items-center justify-between">
                    <h2 className="font-display text-xl font-bold tracking-wide uppercase">
                      {selected.team} Batting
                    </h2>
                    <span className="font-mono text-xs text-text-dim">
                      {selected.totalRuns}-{selected.totalWickets} ({selected.oversText} ov)
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-surface-dim/50 text-[11px] uppercase text-text-dim">
                        <tr>
                          <th className="px-4 py-2.5">Batter</th>
                          <th className="px-4 py-2.5 hidden sm:table-cell">Status</th>
                          <th className="px-3 py-2.5 text-right">R</th>
                          <th className="px-3 py-2.5 text-right">B</th>
                          <th className="px-3 py-2.5 text-right">4s</th>
                          <th className="px-3 py-2.5 text-right">6s</th>
                          <th className="px-3 py-2.5 text-right hidden sm:table-cell">SR</th>
                          <th className="px-4 py-2.5 text-right">PTS</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-outline-subtle">
                        {selected.batters.map((r) => {
                          const sr = r.balls > 0 ? ((r.runs / r.balls) * 100).toFixed(1) : "0.0";
                          return (
                            <tr key={r.cricsheetPlayerId} className="hover:bg-surface-low/40">
                              <td className="px-4 py-2.5">
                                <div className="font-semibold">
                                  {r.leaguePlayerId ? (
                                    <Link href={`/leagues/${id}/players/${r.leaguePlayerId}`} className="hover:text-secondary">
                                      {r.name}
                                    </Link>
                                  ) : (
                                    r.name
                                  )}
                                </div>
                                <div className="text-[11px] text-text-dim">{r.ownerTeamName}</div>
                              </td>
                              <td className="px-4 py-2.5 text-xs text-text-dim hidden sm:table-cell">
                                {r.dismissed ? r.dismissalKind ?? "out" : <span className="text-success font-medium">not out</span>}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums">{r.runs}</td>
                              <td className="px-3 py-2.5 text-right font-mono text-text-muted tabular-nums">{r.balls}</td>
                              <td className="px-3 py-2.5 text-right font-mono text-text-muted tabular-nums">{r.fours}</td>
                              <td className="px-3 py-2.5 text-right font-mono text-text-muted tabular-nums">{r.sixes}</td>
                              <td className="px-3 py-2.5 text-right font-mono text-text-muted tabular-nums hidden sm:table-cell">{sr}</td>
                              <td className="px-4 py-2.5 text-right font-mono font-bold text-secondary tabular-nums">
                                {r.basePoints.toFixed(1)}
                              </td>
                            </tr>
                          );
                        })}
                        <tr className="bg-surface-low/40 text-xs text-text-muted">
                          <td className="px-4 py-2 font-semibold" colSpan={2}>Extras</td>
                          <td className="px-3 py-2 text-right font-mono font-semibold" colSpan={6}>
                            {selected.wides + selected.noBalls}{" "}
                            <span className="text-text-dim">(w {selected.wides}, nb {selected.noBalls})</span>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </section>

                {/* BOWLING Table */}
                <section className="card overflow-hidden">
                  <div className="bg-surface-low px-4 py-2.5 border-b border-outline-subtle">
                    <h2 className="font-display text-xl font-bold tracking-wide uppercase">
                      {selected.opposing} Bowling
                    </h2>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-surface-dim/50 text-[11px] uppercase text-text-dim">
                        <tr>
                          <th className="px-4 py-2.5">Bowler</th>
                          <th className="px-3 py-2.5 text-right">O</th>
                          <th className="px-3 py-2.5 text-right">M</th>
                          <th className="px-3 py-2.5 text-right">R</th>
                          <th className="px-3 py-2.5 text-right">W</th>
                          <th className="px-3 py-2.5 text-right hidden sm:table-cell">ECON</th>
                          <th className="px-4 py-2.5 text-right">PTS</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-outline-subtle">
                        {selected.bowlers.map((r) => {
                          const econ = r.legalBalls > 0 ? ((r.runsConceded / r.legalBalls) * 6).toFixed(2) : "0.00";
                          return (
                            <tr key={r.cricsheetPlayerId} className="hover:bg-surface-low/40">
                              <td className="px-4 py-2.5">
                                <div className="font-semibold">
                                  {r.leaguePlayerId ? (
                                    <Link href={`/leagues/${id}/players/${r.leaguePlayerId}`} className="hover:text-secondary">
                                      {r.name}
                                    </Link>
                                  ) : (
                                    r.name
                                  )}
                                </div>
                                <div className="text-[11px] text-text-dim">{r.ownerTeamName}</div>
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatOvers(r.legalBalls)}</td>
                              <td className="px-3 py-2.5 text-right font-mono text-text-muted tabular-nums">{r.maidens}</td>
                              <td className="px-3 py-2.5 text-right font-mono text-text-muted tabular-nums">{r.runsConceded}</td>
                              <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums">{r.wickets}</td>
                              <td className="px-3 py-2.5 text-right font-mono text-text-muted tabular-nums hidden sm:table-cell">{econ}</td>
                              <td className="px-4 py-2.5 text-right font-mono font-bold text-secondary tabular-nums">
                                {r.basePoints.toFixed(1)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              </div>
            )}

            {/* Match Banter */}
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
