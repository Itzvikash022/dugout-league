"use client";

import { useEffect, useState, use } from "react";
import { useRouter } from "next/navigation";
import { Plus, X, Play } from "lucide-react";
import { LeagueNav } from "@/components/LeagueNav";
import { apiFetch, franchiseBadgeColor, formatCr } from "@/lib/api";
import type { PlayerDoc } from "@/lib/types";

interface UnsoldItem {
  lotId: string;
  status: string;
  player: PlayerDoc | null;
  nominated: boolean;
  nominatedBy: string | null;
}

export default function UnsoldPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const [items, setItems] = useState<UnsoldItem[]>([]);
  const [myCount, setMyCount] = useState(0);
  const [queueCount, setQueueCount] = useState(0);
  const [isAdmin, setIsAdmin] = useState(false);
  const [status, setStatus] = useState("");
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [msg, setMsg] = useState<string | null>(null);

  async function load() {
    const [lg, un] = await Promise.all([
      apiFetch<{ ok: boolean; league: { status: string }; myMembership: { role: string } }>(`/api/leagues/${id}`),
      apiFetch<{ ok: boolean; unsold: UnsoldItem[]; myNominationCount: number; queueCount: number }>(
        `/api/leagues/${id}/auction/unsold`
      ),
    ]);
    setIsAdmin(lg.myMembership?.role === "admin");
    setStatus(lg.league?.status ?? "");
    if (un.ok) {
      setItems(un.unsold);
      setMyCount(un.myNominationCount);
      setQueueCount(un.queueCount);
    }
  }

  useEffect(() => {
    load();
  }, [id]);

  async function nominate(playerId: string) {
    const res = await apiFetch<{ ok: boolean; message: string }>(`/api/leagues/${id}/auction/nominate`, {
      method: "POST",
      body: JSON.stringify({ playerId }),
    });
    setMsg(res.message);
    load();
  }

  async function unnominate(playerId: string) {
    const res = await apiFetch<{ ok: boolean; message: string }>(`/api/leagues/${id}/auction/nominate/${playerId}`, {
      method: "DELETE",
    });
    setMsg(res.message);
    load();
  }

  async function startRound2() {
    const res = await apiFetch<{ ok: boolean; code: string; message: string }>(`/api/leagues/${id}/auction/start-round2`, {
      method: "POST",
    });
    setMsg(res.message);
    if (res.ok && res.code !== "CLOSED") router.push(`/leagues/${id}/auction`);
    else load();
  }

  const filtered = items.filter((it) => roleFilter === "ALL" || it.player?.role === roleFilter);

  return (
    <div className="min-h-screen bg-bg pb-20 md:pb-10">
      <LeagueNav leagueId={id} leagueStatus={status} />
      <main className="mx-auto max-w-[1280px] px-4 py-6 md:px-6 space-y-6">
        <div className="card p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-4xl font-bold">Unsold & Round 2 Queue</h1>
            <p className="text-sm text-text-muted">
              {queueCount} player(s) queued for Round 2 · You nominated {myCount}. Round 2 is final.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <select className="input-field w-auto" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
              {["ALL", "Batter", "Bowler", "All-rounder", "Wicketkeeper"].map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
            {isAdmin && status === "UNSOLD_REVIEW" && (
              <button onClick={startRound2} className="btn-primary text-sm">
                <Play className="h-4 w-4" /> Start Round 2 ({queueCount})
              </button>
            )}
          </div>
        </div>

        {msg && <div className="rounded-md border border-secondary/40 bg-secondary/10 px-4 py-2.5 text-sm text-sky-200">{msg}</div>}

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((it) => (
            <div key={it.lotId} className="card p-4 flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5 mb-1">
                  <span className={`badge border ${franchiseBadgeColor(it.player?.franchise ?? "")}`}>
                    {it.player?.franchise}
                  </span>
                  <span className="badge bg-surface-mid text-text-dim">{it.status}</span>
                </div>
                <div className="font-semibold">{it.player?.name}</div>
                <div className="text-xs text-text-dim font-mono">
                  {it.player?.role} · {formatCr(it.player?.basePrice)}
                </div>
              </div>
              {status === "UNSOLD_REVIEW" && it.player && (
                it.nominated ? (
                  <button
                    onClick={() => unnominate(it.player!._id)}
                    className="btn-secondary text-xs px-3 py-1.5 min-h-[36px]"
                  >
                    <X className="h-3.5 w-3.5" /> Queued
                  </button>
                ) : (
                  <button
                    onClick={() => nominate(it.player!._id)}
                    className="btn-sky text-xs px-3 py-1.5 min-h-[36px]"
                  >
                    <Plus className="h-3.5 w-3.5" /> Nominate
                  </button>
                )
              )}
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
