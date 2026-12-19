"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, KeyRound, LogOut, Trophy, ArrowRight, Loader2, Shield } from "lucide-react";
import { apiFetch } from "@/lib/api";

interface LeagueRow {
  _id: string;
  name: string;
  code: string;
  status: string;
  myRole: string;
  myTeamName: string;
}

export default function LeaguesPage() {
  const router = useRouter();
  const [user, setUser] = useState<{
    _id: string;
    name: string;
    email: string;
    username?: string | null;
    isSuperAdmin?: boolean;
  } | null>(null);
  const [leagues, setLeagues] = useState<LeagueRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [leagueName, setLeagueName] = useState("");
  const [teamName, setTeamName] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [joinTeam, setJoinTeam] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  async function load() {
    try {
      const me = await apiFetch<{ ok: boolean; user: typeof user }>("/api/auth/me");
      if (!me.user) {
        router.replace("/auth");
        return;
      }
      setUser(me.user);
      const res = await apiFetch<{ ok: boolean; leagues: LeagueRow[] }>("/api/leagues");
      setLeagues(res.leagues ?? []);
      setLoading(false);
    } catch {
      router.replace("/auth");
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const res = await apiFetch<{ ok: boolean; league?: { _id: string }; message?: string }>("/api/leagues", {
      method: "POST",
      body: JSON.stringify({ name: leagueName, teamName: teamName || undefined }),
    });
    if (res.ok && res.league) {
      router.push(`/leagues/${res.league._id}/lobby`);
    } else {
      setMsg(res.message ?? "Could not create league.");
    }
  }

  async function handleJoin(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const res = await apiFetch<{ ok: boolean; league?: { _id: string }; message?: string }>("/api/leagues/join", {
      method: "POST",
      body: JSON.stringify({ code: joinCode, teamName: joinTeam || undefined }),
    });
    if (res.ok && res.league) {
      router.push(`/leagues/${res.league._id}/lobby`);
    } else {
      setMsg(res.message ?? "Could not join league.");
    }
  }

  async function handleLogout() {
    await apiFetch("/api/auth/logout", { method: "POST" });
    router.push("/");
  }

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-bg">
        <Loader2 className="h-7 w-7 animate-spin text-primary" />
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-bg pb-16">
      <header className="border-b border-outline-subtle bg-bg">
        <div className="mx-auto flex max-w-[1280px] items-center justify-between px-4 py-4 md:px-6">
          <Link href="/" className="font-display text-2xl font-bold">
            <span className="text-primary">DUGOUT</span> LEAGUE
          </Link>
          <div className="flex items-center gap-3">
            <span className="text-sm text-text-muted hidden sm:inline">{user?.name}</span>
            {user?.isSuperAdmin && (
              <Link
                href="/admin"
                className="btn-secondary text-sm px-4 py-2 border-primary/40 text-primary hover:bg-primary/15"
              >
                <Shield className="h-4 w-4" /> Admin
              </Link>
            )}
            <button onClick={handleLogout} className="btn-secondary text-sm px-4 py-2">
              <LogOut className="h-4 w-4" /> Sign out
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1280px] px-4 py-8 md:px-6 space-y-8">
        {msg && (
          <div className="rounded-md border border-primary/40 bg-primary/10 px-4 py-3 text-sm text-red-200">{msg}</div>
        )}

        {/* My Leagues */}
        <section className="space-y-4">
          <h1 className="font-display text-4xl font-bold">Your Leagues</h1>
          {leagues.length === 0 ? (
            <div className="card p-8 text-center text-text-muted">
              No leagues yet. Create one below or enter a friend&apos;s 6-character invite code.
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {leagues.map((l) => (
                <Link key={l._id} href={`/leagues/${l._id}`} className="card p-5 hover:border-secondary transition space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="badge bg-secondary/15 text-secondary border border-secondary/30">
                      {l.status.replace("_", " ")}
                    </span>
                    <span className="font-mono text-xs text-text-dim">{l.code}</span>
                  </div>
                  <div>
                    <h2 className="font-display text-2xl font-bold flex items-center gap-2">
                      <Trophy className="h-5 w-5 text-tertiary" /> {l.name}
                    </h2>
                    <p className="text-sm text-text-muted mt-0.5">
                      {l.myTeamName} · <span className="uppercase text-xs">{l.myRole}</span>
                    </p>
                  </div>
                  <div className="flex items-center gap-1 text-sm font-semibold text-primary">
                    Open league <ArrowRight className="h-4 w-4" />
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>

        {/* Create & Join */}
        <section className="grid gap-6 md:grid-cols-2">
          <form onSubmit={handleCreate} className="card p-6 space-y-4">
            <h2 className="font-display text-2xl font-bold flex items-center gap-2">
              <Plus className="h-5 w-5 text-primary" /> Create New League
            </h2>
            <input
              className="input-field"
              placeholder="League name (e.g. Sunday Legends)"
              required
              value={leagueName}
              onChange={(e) => setLeagueName(e.target.value)}
            />
            <input
              className="input-field"
              placeholder="Your team name (optional)"
              value={teamName}
              onChange={(e) => setTeamName(e.target.value)}
            />
            <button type="submit" className="btn-primary w-full">Create League</button>
          </form>

          <form onSubmit={handleJoin} className="card p-6 space-y-4">
            <h2 className="font-display text-2xl font-bold flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-secondary" /> Join by Invite Code
            </h2>
            <input
              className="input-field font-mono uppercase tracking-widest"
              placeholder="6-CHAR CODE"
              required
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
            />
            <input
              className="input-field"
              placeholder="Your team name (optional)"
              value={joinTeam}
              onChange={(e) => setJoinTeam(e.target.value)}
            />
            <button type="submit" className="btn-sky w-full">Join League</button>
          </form>
        </section>
      </div>
    </main>
  );
}
