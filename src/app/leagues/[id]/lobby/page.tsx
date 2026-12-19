"use client";

import { useEffect, useState, use } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Copy, RotateCw, CheckCircle2, Play, Users, Database } from "lucide-react";
import { LeagueNav } from "@/components/LeagueNav";
import { apiFetch, formatCr } from "@/lib/api";

interface MemberRow {
  userId: string;
  name: string;
  teamName: string;
  teamColor: string;
  role: string;
  ready: boolean;
  avatarEmoji?: string;
}

export default function LobbyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const [data, setData] = useState<{
    league: {
      name: string;
      code: string;
      status: string;
      settings: {
        maxManagers: number;
        minSquad: number;
        maxSquad: number;
        budget: number;
        bidTimerSeconds: number;
        bidResetSeconds: number;
        defaultBasePrice: number;
      };
    };
    myMembership: { role: string; ready: boolean; userId: string };
    playerCount: number;
    members: MemberRow[];
  } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  async function load() {
    const res = await apiFetch<{ ok: boolean } & NonNullable<typeof data>>(`/api/leagues/${id}`);
    if (res.ok) setData(res);
  }

  useEffect(() => {
    load();
  }, [id]);

  async function toggleReady() {
    if (!data) return;
    await apiFetch(`/api/leagues/${id}/ready`, {
      method: "POST",
      body: JSON.stringify({ ready: !data.myMembership.ready }),
    });
    load();
  }

  async function rotateCode() {
    const res = await apiFetch<{ ok: boolean; code: string }>(`/api/leagues/${id}/invite/rotate`, { method: "POST" });
    if (res.ok) {
      setMsg(`New invite code: ${res.code}`);
      load();
    }
  }

  async function startAuction() {
    setMsg(null);
    const res = await apiFetch<{ ok: boolean; message: string }>(`/api/leagues/${id}/auction/start`, {
      method: "POST",
    });
    if (res.ok) {
      router.push(`/leagues/${id}/auction`);
    } else {
      setMsg(res.message);
    }
  }

  if (!data) {
    return (
      <div className="min-h-screen bg-bg">
        <LeagueNav leagueId={id} />
        <div className="p-10 text-center text-text-muted">Loading lobby...</div>
      </div>
    );
  }

  const isAdmin = data.myMembership.role === "admin";
  const s = data.league.settings;

  return (
    <div className="min-h-screen bg-bg pb-20 md:pb-10">
      <LeagueNav leagueId={id} leagueName={data.league.name} leagueStatus={data.league.status} />

      <main className="mx-auto max-w-[1280px] px-4 py-6 md:px-6 space-y-6">
        {msg && (
          <div className="rounded-md border border-secondary/40 bg-secondary/10 px-4 py-3 text-sm text-sky-200">{msg}</div>
        )}

        <div className="grid gap-6 lg:grid-cols-3">
          {/* Invite + Start */}
          <div className="card p-6 space-y-5 lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="badge bg-secondary/15 text-secondary border border-secondary/30">LOBBY</span>
                <h1 className="font-display text-4xl font-bold mt-1">{data.league.name}</h1>
              </div>
              <div className="flex items-center gap-2">
                <div className="rounded-pill border border-outline-subtle bg-surface-low px-4 py-2 font-mono text-lg font-bold tracking-widest text-tertiary">
                  {data.league.code}
                </div>
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(data.league.code);
                    setMsg("Invite code copied!");
                  }}
                  className="btn-secondary px-3"
                  title="Copy code"
                >
                  <Copy className="h-4 w-4" />
                </button>
                {isAdmin && (
                  <button onClick={rotateCode} className="btn-secondary px-3" title="Rotate code">
                    <RotateCw className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
              <div className="rounded-md bg-surface-low p-3">
                <div className="font-mono text-xl font-bold text-tertiary">{formatCr(s.budget)}</div>
                <div className="text-xs text-text-dim">Budget</div>
              </div>
              <div className="rounded-md bg-surface-low p-3">
                <div className="font-mono text-xl font-bold text-text-main">
                  {s.minSquad}–{s.maxSquad}
                </div>
                <div className="text-xs text-text-dim">Squad Size</div>
              </div>
              <div className="rounded-md bg-surface-low p-3">
                <div className="font-mono text-xl font-bold text-secondary">
                  {s.bidTimerSeconds}s / {s.bidResetSeconds}s
                </div>
                <div className="text-xs text-text-dim">Timer / Reset</div>
              </div>
              <div className="rounded-md bg-surface-low p-3">
                <div className="font-mono text-xl font-bold text-primary">{data.playerCount}</div>
                <div className="text-xs text-text-dim">Players in Pool</div>
              </div>
            </div>

            <div className="flex flex-wrap gap-3 pt-2">
              <button onClick={toggleReady} className={data.myMembership.ready ? "btn-secondary" : "btn-sky"}>
                <CheckCircle2 className="h-4 w-4" />
                {data.myMembership.ready ? "Marked Ready" : "Mark Ready"}
              </button>

              <Link href={`/leagues/${id}/pool`} className="btn-secondary">
                <Database className="h-4 w-4" /> Manage Player Pool
              </Link>

              {isAdmin && ["SETUP", "LOBBY"].includes(data.league.status) && (
                <button onClick={startAuction} className="btn-primary">
                  <Play className="h-4 w-4" /> Start Round 1 Auction
                </button>
              )}

              {["ROUND1", "ROUND2"].includes(data.league.status) && (
                <Link href={`/leagues/${id}/auction`} className="btn-primary">
                  Enter Live Auction
                </Link>
              )}
            </div>
          </div>

          {/* Members */}
          <div className="card p-6 space-y-4">
            <h2 className="font-display text-2xl font-bold flex items-center gap-2">
              <Users className="h-5 w-5 text-secondary" /> Managers ({data.members.length}/{s.maxManagers})
            </h2>
            <div className="space-y-2.5">
              {data.members.map((m) => (
                <div
                  key={m.userId}
                  className="flex items-center justify-between rounded-md border border-outline-subtle bg-surface-low px-3.5 py-2.5"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="h-3 w-3 rounded-full" style={{ backgroundColor: m.teamColor }} />
                    <div>
                      <div className="font-semibold text-sm">{m.teamName}</div>
                      <div className="text-xs text-text-dim">
                        {m.name} · {m.role}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`badge ${
                      m.ready ? "bg-success-container text-green-300" : "bg-surface-mid text-text-dim"
                    }`}
                  >
                    {m.ready ? "READY" : "WAITING"}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
