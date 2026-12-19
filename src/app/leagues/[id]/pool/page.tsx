"use client";

import { useEffect, useMemo, useState, use } from "react";
import { Upload, Search, CheckCircle2, AlertCircle, Trash2, Sparkles, Loader2, ChevronDown, ChevronRight } from "lucide-react";
import { LeagueNav } from "@/components/LeagueNav";
import { apiFetch, franchiseBadgeColor, formatCr } from "@/lib/api";
import type { PlayerDoc } from "@/lib/types";

const TEAM_ORDER = ["MI", "RCB", "CSK", "KKR", "SRH", "RR", "DC", "PBKS", "GT", "LSG"];

export default function PlayerPoolPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [players, setPlayers] = useState<PlayerDoc[]>([]);
  const [search, setSearch] = useState("");
  const [franchise, setFranchise] = useState("ALL");
  const [role, setRole] = useState("ALL");
  const [csvText, setCsvText] = useState("name,franchise,role,basePrice\n");
  const [importMsg, setImportMsg] = useState<string | null>(null);
  const [prefilling, setPrefilling] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [candidates, setCandidates] = useState<Array<{ _id: string; name: string; team: string }>>([]);
  const [mapInput, setMapInput] = useState<Record<string, string>>({});
  const [collapsedTeams, setCollapsedTeams] = useState<Record<string, boolean>>({});

  async function load() {
    const [lg, pl] = await Promise.all([
      apiFetch<{ ok: boolean; myMembership: { role: string } }>(`/api/leagues/${id}`),
      apiFetch<{ ok: boolean; players: PlayerDoc[] }>(
        `/api/leagues/${id}/players?franchise=${franchise}&role=${role}&q=${encodeURIComponent(search)}`
      ),
    ]);
    const admin = lg.myMembership?.role === "admin";
    setIsAdmin(admin);
    if (pl.ok) setPlayers(pl.players);
    if (admin) {
      const c = await apiFetch<{ ok: boolean; candidates: typeof candidates }>(`/api/leagues/${id}/mapping-candidates`);
      if (c.ok) setCandidates(c.candidates);
    }
  }

  useEffect(() => {
    load();
  }, [id, franchise, role]);

  const groupedByTeam = useMemo(() => {
    const map = new Map<string, PlayerDoc[]>();
    for (const p of players) {
      const key = p.franchise || "OTHER";
      const arr = map.get(key) ?? [];
      arr.push(p);
      map.set(key, arr);
    }
    const keys = Array.from(map.keys()).sort((a, b) => {
      const ia = TEAM_ORDER.indexOf(a);
      const ib = TEAM_ORDER.indexOf(b);
      if (ia === -1 && ib === -1) return a.localeCompare(b);
      if (ia === -1) return 1;
      if (ib === -1) return -1;
      return ia - ib;
    });
    return keys.map((team) => ({
      team,
      players: (map.get(team) ?? []).sort((a, b) => b.basePrice - a.basePrice || a.name.localeCompare(b.name)),
    }));
  }, [players]);

  function toggleTeam(team: string) {
    setCollapsedTeams((prev) => ({ ...prev, [team]: !prev[team] }));
  }

  async function handleImport(dryRun: boolean) {
    setImportMsg(null);
    const res = await apiFetch<{ ok: boolean; count?: number; errors?: string[]; message?: string }>(
      `/api/leagues/${id}/players/import`,
      {
        method: "POST",
        body: JSON.stringify({ csv: csvText, dryRun }),
      }
    );
    if (res.ok) {
      setImportMsg(
        dryRun
          ? `Dry run OK: ${res.count} valid player(s), ${res.errors?.length ?? 0} error(s).`
          : `Imported ${res.count} player(s)!`
      );
      if (!dryRun) load();
    } else {
      setImportMsg(res.message ?? "Import failed.");
    }
  }

  async function handlePrefillIpl() {
    setPrefilling(true);
    setImportMsg(null);
    try {
      const res = await apiFetch<{ ok: boolean; added?: number; skipped?: number; seasonUsed?: string | null; message?: string }>(
        `/api/leagues/${id}/players/prefill-ipl`,
        {
          method: "POST",
          body: JSON.stringify({ perTeam: 25 }),
        }
      );
      if (res.ok) {
        setImportMsg(
          `Prefilled ${res.added ?? 0} real IPL player(s) from Cricsheet${res.seasonUsed ? ` (${res.seasonUsed})` : ""}` +
            (res.skipped ? ` · ${res.skipped} already existed.` : ".")
        );
        load();
      } else {
        setImportMsg(res.message ?? "Prefill failed.");
      }
    } finally {
      setPrefilling(false);
    }
  }

  async function removePlayer(playerId: string) {
    await apiFetch(`/api/leagues/${id}/players/${playerId}`, { method: "DELETE" });
    load();
  }

  async function assignMapping(playerId: string) {
    const cricsheetId = mapInput[playerId];
    if (!cricsheetId) return;
    await apiFetch(`/api/leagues/${id}/players/${playerId}/map`, {
      method: "PATCH",
      body: JSON.stringify({ cricsheetId }),
    });
    load();
  }

  const unmappedCount = players.filter((p) => p.mappingStatus !== "mapped").length;

  return (
    <div className="min-h-screen bg-bg pb-20 md:pb-10">
      <LeagueNav leagueId={id} />
      <main className="mx-auto max-w-[1280px] px-4 py-6 md:px-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-4xl font-bold">Player Pool</h1>
            <p className="text-sm text-text-muted">
              {players.length} active players across {groupedByTeam.length} team(s) · {unmappedCount} need Cricsheet ID mapping
            </p>
          </div>
          {isAdmin && (
            <button
              onClick={handlePrefillIpl}
              disabled={prefilling}
              className="btn-sky text-sm"
            >
              {prefilling ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Loading IPL squads...
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" /> Prefill 25/Team (Cricsheet API)
                </>
              )}
            </button>
          )}
        </div>

        {/* CSV Import (Admin) */}
        {isAdmin && (
          <div className="card p-5 space-y-3">
            <h2 className="font-display text-2xl font-bold flex items-center gap-2">
              <Upload className="h-5 w-5 text-secondary" /> Import Players CSV
            </h2>
            <p className="text-xs text-text-dim">
              Columns: <code>name,franchise,role,nationality,basePrice,cricsheetId</code>
            </p>
            <textarea
              className="input-field font-mono text-xs min-h-[110px]"
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
            />
            <div className="flex flex-wrap items-center gap-3">
              <button onClick={() => handleImport(true)} className="btn-secondary text-sm">
                Dry-run Preview
              </button>
              <button onClick={() => handleImport(false)} className="btn-primary text-sm">
                Import Players
              </button>
              {importMsg && <span className="text-sm text-secondary">{importMsg}</span>}
            </div>
          </div>
        )}

        {/* Filters */}
        <div className="card p-4 flex flex-wrap gap-3 items-center">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="h-4 w-4 absolute left-3 top-3.5 text-text-dim" />
            <input
              className="input-field pl-9"
              placeholder="Search player or franchise..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && load()}
            />
          </div>
          <select className="input-field w-auto" value={franchise} onChange={(e) => setFranchise(e.target.value)}>
            {["ALL", ...TEAM_ORDER].map((f) => (
              <option key={f} value={f}>{f}</option>
            ))}
          </select>
          <select className="input-field w-auto" value={role} onChange={(e) => setRole(e.target.value)}>
            {["ALL", "Batter", "Bowler", "All-rounder", "Wicketkeeper"].map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
          <button onClick={load} className="btn-secondary text-sm">Apply</button>
        </div>

        {/* Team-Grouped Player Tables */}
        {groupedByTeam.length === 0 ? (
          <div className="card p-8 text-center text-text-muted">No players match your filters.</div>
        ) : (
          <div className="space-y-4">
            {groupedByTeam.map(({ team, players: teamPlayers }) => {
              const collapsed = Boolean(collapsedTeams[team]);
              const mappedCount = teamPlayers.filter((p) => p.mappingStatus === "mapped").length;
              return (
                <section key={team} className="card overflow-hidden">
                  <button
                    type="button"
                    onClick={() => toggleTeam(team)}
                    className="flex w-full items-center justify-between bg-surface-low px-4 py-3 text-left hover:bg-surface-mid/70 transition"
                  >
                    <div className="flex items-center gap-3">
                      {collapsed ? (
                        <ChevronRight className="h-4 w-4 text-text-dim" />
                      ) : (
                        <ChevronDown className="h-4 w-4 text-text-dim" />
                      )}
                      <span className={`badge border text-sm font-bold px-3 py-1 ${franchiseBadgeColor(team)}`}>
                        {team}
                      </span>
                      <span className="font-display text-2xl font-bold">{teamPlayers.length} players</span>
                    </div>
                    <span className="font-mono text-xs text-text-dim">
                      {mappedCount}/{teamPlayers.length} mapped
                    </span>
                  </button>

                  {!collapsed && (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead className="bg-surface-dim/50 text-xs uppercase text-text-dim">
                          <tr>
                            <th className="px-4 py-2.5">Player</th>
                            <th className="px-4 py-2.5">Role</th>
                            <th className="px-4 py-2.5 text-right">Base Price</th>
                            <th className="px-4 py-2.5">Cricsheet Map</th>
                            {isAdmin && <th className="px-4 py-2.5 text-right">Action</th>}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-outline-subtle">
                          {teamPlayers.map((p) => (
                            <tr key={p._id} className="hover:bg-surface-low/50">
                              <td className="px-4 py-2.5 font-semibold">{p.name}</td>
                              <td className="px-4 py-2.5 text-text-muted">{p.role}</td>
                              <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatCr(p.basePrice)}</td>
                              <td className="px-4 py-2.5">
                                {p.mappingStatus === "mapped" ? (
                                  <span className="inline-flex items-center gap-1 text-xs text-success">
                                    <CheckCircle2 className="h-3.5 w-3.5" /> {p.cricsheetId}
                                  </span>
                                ) : isAdmin ? (
                                  <div className="flex items-center gap-1.5">
                                    <input
                                      list={`cand-${p._id}`}
                                      className="input-field py-1 px-2 min-h-[32px] text-xs w-40"
                                      placeholder="Cricsheet ID"
                                      value={mapInput[p._id] ?? ""}
                                      onChange={(e) => setMapInput({ ...mapInput, [p._id]: e.target.value })}
                                    />
                                    <datalist id={`cand-${p._id}`}>
                                      {candidates.map((c) => (
                                        <option key={c._id} value={c._id}>{c.name} ({c.team})</option>
                                      ))}
                                    </datalist>
                                    <button onClick={() => assignMapping(p._id)} className="btn-sky py-1 px-2.5 min-h-[32px] text-xs">
                                      Assign
                                    </button>
                                  </div>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-xs text-tertiary">
                                    <AlertCircle className="h-3.5 w-3.5" /> {p.mappingStatus}
                                  </span>
                                )}
                              </td>
                              {isAdmin && (
                                <td className="px-4 py-2.5 text-right">
                                  <button
                                    onClick={() => removePlayer(p._id)}
                                    className="text-text-dim hover:text-primary"
                                    title="Remove player"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                </td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
