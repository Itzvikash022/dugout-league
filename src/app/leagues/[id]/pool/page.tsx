"use client";

import { useEffect, useMemo, useState, use } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Search, LayoutGrid, List, Trash2, Globe, ArrowLeft } from "lucide-react";
import { LeagueNav } from "@/components/LeagueNav";
import { FranchiseCrest } from "@/components/ui/FranchiseCrest";
import { PlayerPhoto } from "@/components/ui/PlayerPhoto";
import { apiFetch, formatCr } from "@/lib/api";
import { FRANCHISES, getFranchiseMeta, isOverseasPlayer } from "@/lib/franchises";
import type { PlayerDoc } from "@/lib/types";

const ROLE_ORDER = ["Batter", "Wicketkeeper", "All-rounder", "Bowler"] as const;

export default function PlayerPoolPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const searchParams = useSearchParams();
  const initialFranchise = (searchParams.get("franchise") ?? "ALL").toUpperCase();
  const initialQuery = searchParams.get("q") ?? "";

  const [players, setPlayers] = useState<PlayerDoc[]>([]);
  const [search, setSearch] = useState(initialQuery);
  const [franchise, setFranchise] = useState(initialFranchise);
  const [role, setRole] = useState("ALL");
  const [view, setView] = useState<"grid" | "table">("grid");
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);

  // Sync URL query params when navigating from Teams or Command Palette
  useEffect(() => {
    const f = (searchParams.get("franchise") ?? "ALL").toUpperCase();
    const q = searchParams.get("q") ?? "";
    setFranchise(f);
    setSearch(q);
  }, [searchParams]);

  async function load(targetFranchise = franchise, targetRole = role, targetSearch = search) {
    setLoading(true);
    try {
      const [lg, pl] = await Promise.all([
        apiFetch<{ ok: boolean; myMembership: { role: string } }>(`/api/leagues/${id}`),
        apiFetch<{ ok: boolean; players: PlayerDoc[] }>(
          `/api/leagues/${id}/players?franchise=${encodeURIComponent(targetFranchise)}&role=${encodeURIComponent(targetRole)}&q=${encodeURIComponent(targetSearch)}`
        ),
      ]);
      setIsAdmin(lg.myMembership?.role === "admin");
      if (pl.ok) setPlayers(pl.players ?? []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load(franchise, role, search);
  }, [id, franchise, role]);

  const filteredPlayers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return players
      .filter((p) => {
        if (franchise !== "ALL" && p.franchise !== franchise) return false;
        if (role !== "ALL" && p.role !== role) return false;
        if (q && !p.name.toLowerCase().includes(q) && !p.franchise.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => {
        const ra = ROLE_ORDER.indexOf(a.role as (typeof ROLE_ORDER)[number]);
        const rb = ROLE_ORDER.indexOf(b.role as (typeof ROLE_ORDER)[number]);
        if (ra !== rb) return ra - rb;
        return (b.iplPriceCr ?? b.basePrice) - (a.iplPriceCr ?? a.basePrice) || a.name.localeCompare(b.name);
      });
  }, [players, franchise, role, search]);

  async function removePlayer(playerId: string) {
    await apiFetch(`/api/leagues/${id}/players/${playerId}`, { method: "DELETE" });
    load();
  }

  const activeMeta = franchise !== "ALL" ? getFranchiseMeta(franchise) : null;
  const overseasCount = filteredPlayers.filter((p) => isOverseasPlayer(p.nationality)).length;

  return (
    <div className="min-h-screen bg-bg pb-20 md:pb-10">
      <LeagueNav leagueId={id} />
      <main className="mx-auto max-w-[1280px] px-4 py-6 md:px-6 space-y-5">
        {/* Header */}
        <div
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-outline-subtle pb-5"
          style={activeMeta ? { borderBottomColor: activeMeta.accent } : undefined}
        >
          <div className="flex items-center gap-3.5">
            {activeMeta && <FranchiseCrest code={activeMeta.code} size="lg" />}
            <div>
              <Link
                href={`/leagues/${id}/teams`}
                className="inline-flex items-center gap-1 text-xs text-text-muted hover:text-text-main mb-1"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> All teams
              </Link>
              <h1 className="font-display text-4xl font-bold leading-none">
                {activeMeta ? activeMeta.name : "All players"}
              </h1>
              <p className="text-sm text-text-muted mt-1">
                {filteredPlayers.length} players · {overseasCount} overseas
              </p>
            </div>
          </div>

          {/* Grid / Table toggle */}
          <div className="inline-flex rounded-lg border border-outline-subtle bg-surface-low p-1 self-start">
            <button
              type="button"
              onClick={() => setView("grid")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                view === "grid" ? "bg-surface-mid text-text-main" : "text-text-muted hover:text-text-main"
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" /> Grid
            </button>
            <button
              type="button"
              onClick={() => setView("table")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                view === "table" ? "bg-surface-mid text-text-main" : "text-text-muted hover:text-text-main"
              }`}
            >
              <List className="h-3.5 w-3.5" /> Table
            </button>
          </div>
        </div>

        {/* Franchise chip bar */}
        <div className="flex gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setFranchise("ALL")}
            className={`shrink-0 rounded-pill border px-3.5 py-1.5 text-xs font-semibold transition ${
              franchise === "ALL"
                ? "border-primary bg-primary/15 text-primary"
                : "border-outline-subtle bg-surface-low text-text-muted hover:text-text-main"
            }`}
          >
            All teams
          </button>
          {FRANCHISES.map((f) => {
            const active = franchise === f.code;
            return (
              <button
                key={f.code}
                type="button"
                onClick={() => setFranchise(f.code)}
                style={active ? { borderColor: f.accent, backgroundColor: f.accentSoft, color: "#fff" } : undefined}
                className={`shrink-0 inline-flex items-center gap-1.5 rounded-pill border px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? ""
                    : "border-outline-subtle bg-surface-low text-text-muted hover:text-text-main"
                }`}
              >
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: f.accent }} />
                {f.code}
              </button>
            );
          })}
        </div>

        {/* Search & Role Filters */}
        <div className="flex flex-wrap gap-3 items-center">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="h-4 w-4 absolute left-3 top-3.5 text-text-dim" />
            <input
              className="input-field pl-9"
              placeholder="Search player name..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select className="input-field w-auto" value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="ALL">All roles</option>
            {ROLE_ORDER.map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
        </div>

        {/* Content */}
        {loading ? (
          <div className="grid gap-4 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {Array.from({ length: 10 }).map((_, i) => (
              <div key={i} className="h-56 rounded-xl bg-surface-low animate-pulse" />
            ))}
          </div>
        ) : filteredPlayers.length === 0 ? (
          <div className="rounded-xl border border-outline-subtle bg-surface-lowest p-8 text-center text-text-muted">
            No players match your filters.
          </div>
        ) : view === "grid" ? (
          <div className="grid gap-4 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {filteredPlayers.map((p) => {
              const fm = getFranchiseMeta(p.franchise);
              const overseas = isOverseasPlayer(p.nationality);
              return (
                <article
                  key={p._id}
                  className="group relative overflow-hidden rounded-xl border border-outline-subtle bg-surface-lowest transition hover:border-outline-strong flex flex-col"
                  style={{ borderTop: `3px solid ${fm.accent}` }}
                >
                  <div
                    className="relative aspect-[4/3] w-full overflow-hidden flex items-end justify-center pt-2"
                    style={{
                      background: `radial-gradient(circle at 50% 60%, ${fm.accentSoft} 0%, rgba(15,23,42,0.85) 85%)`,
                    }}
                  >
                    <PlayerPhoto
                      name={p.name}
                      role={p.role}
                      className="h-full w-full object-contain object-bottom transition-transform duration-200 group-hover:scale-105 drop-shadow-[0_6px_12px_rgba(0,0,0,0.45)]"
                    />
                    <div className="absolute top-2 left-2">
                      <FranchiseCrest code={p.franchise} size="sm" />
                    </div>
                    {overseas && (
                      <span
                        title={p.nationality || "Overseas"}
                        className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-pill bg-black/75 px-2 py-0.5 text-[10px] font-semibold text-tertiary backdrop-blur-sm"
                      >
                        <Globe className="h-2.5 w-2.5" /> OS
                      </span>
                    )}
                  </div>

                  <div className="p-3.5 flex flex-col flex-1 gap-2">
                    <div>
                      <h3 className="font-display text-xl font-bold leading-tight text-text-main line-clamp-1">
                        {p.name}
                      </h3>
                      <p className="text-xs text-text-muted">{p.role}</p>
                    </div>

                    <div className="mt-auto flex items-end justify-between pt-2 border-t border-outline-subtle/60">
                      <div>
                        <div className="text-[10px] text-text-dim">{p.iplStatus || "Squad"}</div>
                        <div className="font-mono text-xs font-bold text-tertiary tabular-nums">
                          {p.iplPriceCr ? formatCr(p.iplPriceCr) : formatCr(p.basePrice)}
                        </div>
                      </div>
                      {isAdmin && (
                        <button
                          onClick={() => removePlayer(p._id)}
                          className="text-text-dim hover:text-primary p-1"
                          title="Remove player"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-outline-subtle bg-surface-lowest">
            <table className="w-full text-left text-sm">
              <thead className="bg-surface-low text-xs text-text-dim">
                <tr>
                  <th className="px-4 py-3 font-medium">Player</th>
                  <th className="px-4 py-3 font-medium">Team</th>
                  <th className="px-4 py-3 font-medium">Role</th>
                  <th className="px-4 py-3 font-medium hidden sm:table-cell">Status</th>
                  <th className="px-4 py-3 text-right font-medium">IPL price</th>
                  <th className="px-4 py-3 text-right font-medium">Base</th>
                  {isAdmin && <th className="px-4 py-3 text-right font-medium">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-subtle">
                {filteredPlayers.map((p) => {
                  const overseas = isOverseasPlayer(p.nationality);
                  return (
                    <tr key={p._id} className="hover:bg-surface-low/50">
                      <td className="px-4 py-2.5 font-semibold">
                        <span className="inline-flex items-center gap-1.5">
                          {p.name}
                          {overseas && (
                            <span className="rounded-pill bg-tertiary/15 text-tertiary px-1.5 py-0.5 text-[10px] font-medium">
                              OS
                            </span>
                          )}
                        </span>
                      </td>
                      <td className="px-4 py-2.5">
                        <FranchiseCrest code={p.franchise} size="sm" />
                      </td>
                      <td className="px-4 py-2.5 text-text-muted">{p.role}</td>
                      <td className="px-4 py-2.5 text-text-dim text-xs hidden sm:table-cell">
                        {p.iplStatus || "—"}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-tertiary">
                        {p.iplPriceCr ? formatCr(p.iplPriceCr) : "—"}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        {formatCr(p.basePrice)}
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
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </div>
  );
}
