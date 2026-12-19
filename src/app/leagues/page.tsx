"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, LogOut, Loader2, Shield } from "lucide-react";
import { apiFetch } from "@/lib/api";

export default function LeaguesPage() {
  const router = useRouter();
  const [user, setUser] = useState<{
    _id: string;
    name: string;
    isSuperAdmin?: boolean;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [leagueName, setLeagueName] = useState("Dugout League");
  const [teamName, setTeamName] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const me = await apiFetch<{ ok: boolean; user: typeof user }>("/api/auth/me");
        if (!me.user) {
          router.replace("/auth");
          return;
        }
        if (!active) return;
        setUser(me.user);

        // Single-group global mode: go straight into the one active group
        const globalRes = await apiFetch<{ ok: boolean; league: { _id: string } | null }>("/api/leagues/global");
        if (globalRes.ok && globalRes.league) {
          router.replace(`/leagues/${globalRes.league._id}`);
          return;
        }
        if (active) setLoading(false);
      } catch {
        router.replace("/auth");
      }
    })();
    return () => {
      active = false;
    };
  }, [router]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const res = await apiFetch<{ ok: boolean; league?: { _id: string }; message?: string }>("/api/leagues", {
      method: "POST",
      body: JSON.stringify({ name: leagueName, teamName: teamName || undefined }),
    });
    if (res.ok && res.league) {
      router.replace(`/leagues/${res.league._id}/lobby`);
    } else {
      setMsg(res.message ?? "Could not initialize group.");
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

  // Shown only once if the database has no group yet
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

      <div className="mx-auto max-w-md px-4 py-16">
        <form onSubmit={handleCreate} className="card p-6 space-y-4">
          <h1 className="font-display text-3xl font-bold flex items-center gap-2">
            <Plus className="h-6 w-6 text-primary" /> Set Up Your Group
          </h1>
          <p className="text-sm text-text-muted">
            Single-group global mode: create the group once and every signed-in friend joins automatically.
          </p>
          {msg && (
            <div className="rounded-md border border-primary/40 bg-primary/10 px-4 py-3 text-sm text-red-200">{msg}</div>
          )}
          <input
            className="input-field"
            placeholder="Group name (e.g. Dugout Legends)"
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
          <button type="submit" className="btn-primary w-full">Initialize Group</button>
        </form>
      </div>
    </main>
  );
}
