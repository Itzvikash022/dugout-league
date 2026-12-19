"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Search, X } from "lucide-react";
import { FRANCHISES } from "@/lib/franchises";
import { apiFetch } from "@/lib/api";
import { FranchiseCrest } from "./FranchiseCrest";
import type { PlayerDoc } from "@/lib/types";

interface CommandPaletteProps {
  leagueId: string;
  open: boolean;
  onClose: () => void;
}

export function CommandPalette({ leagueId, open, onClose }: CommandPaletteProps) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [players, setPlayers] = useState<PlayerDoc[]>([]);

  useEffect(() => {
    if (!open || players.length > 0) return;
    apiFetch<{ ok: boolean; players: PlayerDoc[] }>(`/api/leagues/${leagueId}/players`)
      .then((res) => {
        if (res.ok) setPlayers(res.players);
      })
      .catch(() => {});
  }, [open, leagueId, players.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && open) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const q = query.trim().toLowerCase();
  const matchedTeams = useMemo(
    () =>
      FRANCHISES.filter(
        (f) => !q || f.code.toLowerCase().includes(q) || f.name.toLowerCase().includes(q)
      ).slice(0, 6),
    [q]
  );

  const matchedPlayers = useMemo(
    () =>
      q
        ? players
            .filter(
              (p) =>
                p.name.toLowerCase().includes(q) ||
                p.franchise.toLowerCase().includes(q) ||
                p.role.toLowerCase().includes(q)
            )
            .slice(0, 12)
        : players.slice(0, 8),
    [players, q]
  );

  if (!open) return null;

  function go(href: string) {
    onClose();
    setQuery("");
    router.push(href);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 px-4 pt-20 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-xl border border-outline-subtle bg-surface-lowest shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-outline-subtle px-4 py-3">
          <Search className="h-4 w-4 text-text-dim" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to any player or team..."
            className="w-full bg-transparent text-sm text-text-main placeholder:text-text-dim focus:outline-none"
          />
          <button onClick={onClose} className="text-text-dim hover:text-text-main" aria-label="Close search">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto p-2 space-y-3">
          {matchedTeams.length > 0 && (
            <div>
              <div className="px-2 pb-1 text-xs font-medium text-text-dim">Teams</div>
              <div className="space-y-0.5">
                {matchedTeams.map((t) => (
                  <button
                    key={t.code}
                    onClick={() => go(`/leagues/${leagueId}/pool?franchise=${t.code}`)}
                    className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-surface-low"
                  >
                    <FranchiseCrest code={t.code} size="sm" />
                    <span className="font-semibold text-text-main">{t.name}</span>
                    <span className="ml-auto text-xs text-text-dim">{t.city}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {matchedPlayers.length > 0 && (
            <div>
              <div className="px-2 pb-1 text-xs font-medium text-text-dim">Players</div>
              <div className="space-y-0.5">
                {matchedPlayers.map((p) => (
                  <button
                    key={p._id}
                    onClick={() => go(`/leagues/${leagueId}/pool?q=${encodeURIComponent(p.name)}`)}
                    className="flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-surface-low"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FranchiseCrest code={p.franchise} size="sm" />
                      <span className="font-medium truncate">{p.name}</span>
                    </div>
                    <span className="text-xs text-text-dim shrink-0">{p.role}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {matchedTeams.length === 0 && matchedPlayers.length === 0 && (
            <p className="px-3 py-6 text-center text-sm text-text-dim">No matching teams or players.</p>
          )}
        </div>
      </div>
    </div>
  );
}
