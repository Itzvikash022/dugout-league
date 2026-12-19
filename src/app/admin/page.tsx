"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ExternalLink,
  KeyRound,
  Loader2,
  Shield,
  Trash2,
  Trophy,
  Users,
} from "lucide-react";
import { apiFetch } from "@/lib/api";

interface AdminUserRow {
  _id: string;
  name: string;
  username: string | null;
  email: string;
  avatarEmoji?: string;
  leagueCount: number;
  createdAt: string;
}

interface AdminLeagueRow {
  _id: string;
  name: string;
  code: string;
  status: string;
  ownerName: string;
  ownerUsername: string | null;
  memberCount: number;
  createdAt: string;
}

export default function SuperAdminPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [leagues, setLeagues] = useState<AdminLeagueRow[]>([]);
  const [resetTarget, setResetTarget] = useState<AdminUserRow | null>(null);
  const [newPin, setNewPin] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  async function loadOverview() {
    try {
      const me = await apiFetch<{
        ok: boolean;
        user: { _id: string; isSuperAdmin?: boolean } | null;
      }>("/api/auth/me");
      if (!me.user) {
        router.replace("/auth");
        return;
      }
      if (!me.user.isSuperAdmin) {
        router.replace("/leagues");
        return;
      }
      const res = await apiFetch<{
        ok: boolean;
        users?: AdminUserRow[];
        leagues?: AdminLeagueRow[];
        message?: string;
      }>("/api/super-admin/overview");
      if (!res.ok) {
        setNotice({ type: "err", text: res.message ?? "Could not load admin overview." });
      } else {
        setUsers(res.users ?? []);
        setLeagues(res.leagues ?? []);
      }
      setLoading(false);
    } catch {
      router.replace("/leagues");
    }
  }

  useEffect(() => {
    loadOverview();
  }, []);

  async function handleResetPin(e: React.FormEvent) {
    e.preventDefault();
    if (!resetTarget) return;
    if (!/^\d{4,6}$/.test(newPin)) {
      setNotice({ type: "err", text: "PIN must be 4 to 6 digits." });
      return;
    }
    setBusyId(resetTarget._id);
    setNotice(null);
    try {
      const res = await apiFetch<{ ok: boolean; message?: string }>(
        `/api/super-admin/users/${resetTarget._id}/reset-pin`,
        {
          method: "POST",
          body: JSON.stringify({ newPin }),
        }
      );
      if (!res.ok) {
        setNotice({ type: "err", text: res.message ?? "Failed to reset PIN." });
      } else {
        setNotice({
          type: "ok",
          text: `PIN reset for ${resetTarget.name}${resetTarget.username ? ` (@${resetTarget.username})` : ""}.`,
        });
        setResetTarget(null);
        setNewPin("");
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteLeague(league: AdminLeagueRow) {
    if (!window.confirm(`Delete league "${league.name}" (${league.code}) and all its data?`)) {
      return;
    }
    setBusyId(league._id);
    setNotice(null);
    try {
      const res = await apiFetch<{ ok: boolean; message?: string }>(
        `/api/super-admin/leagues/${league._id}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        setNotice({ type: "err", text: res.message ?? "Could not delete league." });
      } else {
        setLeagues((prev) => prev.filter((l) => l._id !== league._id));
        setNotice({ type: "ok", text: res.message ?? "League deleted." });
      }
    } finally {
      setBusyId(null);
    }
  }

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-bg">
        <Loader2 className="h-7 w-7 animate-spin text-primary" />
      </main>
    );
  }

  const activeAuctions = leagues.filter(
    (l) => l.status === "ROUND1" || l.status === "ROUND2" || l.status === "UNSOLD_REVIEW"
  ).length;

  return (
    <main className="min-h-screen bg-bg pb-16">
      <header className="border-b border-outline-subtle bg-bg">
        <div className="mx-auto flex max-w-[1280px] items-center justify-between px-4 py-4 md:px-6">
          <div className="flex items-center gap-3">
            <Link
              href="/leagues"
              className="inline-flex items-center gap-1.5 rounded-pill border border-outline-subtle px-3 py-1.5 text-xs font-semibold text-text-muted hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Leagues
            </Link>
            <h1 className="flex items-center gap-2 font-display text-2xl font-bold text-white">
              <Shield className="h-5 w-5 text-primary" /> Platform Admin
            </h1>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1280px] space-y-8 px-4 py-8 md:px-6">
        {notice && (
          <div
            className={`rounded-md border px-4 py-3 text-sm ${
              notice.type === "ok"
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                : "border-primary/40 bg-primary/10 text-red-200"
            }`}
          >
            {notice.text}
          </div>
        )}

        {/* Summary cards */}
        <section className="grid gap-4 sm:grid-cols-3">
          <div className="card p-5 space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-text-dim">
              <Users className="h-4 w-4 text-secondary" /> Total Users
            </div>
            <div className="font-mono text-3xl font-bold text-white">{users.length}</div>
          </div>
          <div className="card p-5 space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-text-dim">
              <Trophy className="h-4 w-4 text-tertiary" /> Total Leagues
            </div>
            <div className="font-mono text-3xl font-bold text-white">{leagues.length}</div>
          </div>
          <div className="card p-5 space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-text-dim">
              <Shield className="h-4 w-4 text-primary" /> Active Auctions
            </div>
            <div className="font-mono text-3xl font-bold text-white">{activeAuctions}</div>
          </div>
        </section>

        {/* Users Table */}
        <section className="card overflow-hidden">
          <div className="border-b border-outline-subtle px-5 py-4">
            <h2 className="font-display text-2xl font-bold text-white">Users</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-outline-subtle bg-surface-low text-xs uppercase tracking-wider text-text-dim">
                <tr>
                  <th className="px-5 py-3">User</th>
                  <th className="px-5 py-3">Username</th>
                  <th className="px-5 py-3">Leagues</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-subtle">
                {users.map((u) => (
                  <tr key={u._id} className="hover:bg-surface-low/60">
                    <td className="px-5 py-3 font-medium text-white">
                      <span className="mr-2">{u.avatarEmoji ?? "🏏"}</span>
                      {u.name}
                    </td>
                    <td className="px-5 py-3 font-mono text-xs text-secondary">
                      {u.username ? `@${u.username}` : u.email}
                    </td>
                    <td className="px-5 py-3 font-mono text-text-muted">{u.leagueCount}</td>
                    <td className="px-5 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setResetTarget(u);
                          setNewPin("");
                          setNotice(null);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-pill border border-outline-subtle bg-surface-mid px-3 py-1.5 text-xs font-semibold text-text-main hover:border-secondary"
                      >
                        <KeyRound className="h-3.5 w-3.5 text-tertiary" /> Reset PIN
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Leagues Table */}
        <section className="card overflow-hidden">
          <div className="border-b border-outline-subtle px-5 py-4">
            <h2 className="font-display text-2xl font-bold text-white">Leagues</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-outline-subtle bg-surface-low text-xs uppercase tracking-wider text-text-dim">
                <tr>
                  <th className="px-5 py-3">League</th>
                  <th className="px-5 py-3">Code</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3">Owner</th>
                  <th className="px-5 py-3">Members</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-subtle">
                {leagues.map((l) => (
                  <tr key={l._id} className="hover:bg-surface-low/60">
                    <td className="px-5 py-3 font-medium text-white">{l.name}</td>
                    <td className="px-5 py-3 font-mono text-xs text-text-muted">{l.code}</td>
                    <td className="px-5 py-3">
                      <span className="badge border border-secondary/30 bg-secondary/15 text-secondary">
                        {l.status.replace("_", " ")}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-text-muted">
                      {l.ownerName}
                      {l.ownerUsername && (
                        <span className="ml-1 font-mono text-xs text-text-dim">
                          @{l.ownerUsername}
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3 font-mono text-text-muted">{l.memberCount}</td>
                    <td className="px-5 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <Link
                          href={`/leagues/${l._id}`}
                          className="inline-flex items-center gap-1 rounded-pill border border-outline-subtle px-3 py-1.5 text-xs font-semibold text-text-muted hover:text-white"
                        >
                          Open <ExternalLink className="h-3 w-3" />
                        </Link>
                        <button
                          type="button"
                          disabled={busyId === l._id}
                          onClick={() => handleDeleteLeague(l)}
                          className="inline-flex items-center gap-1 rounded-pill border border-primary/40 bg-primary/15 px-3 py-1.5 text-xs font-semibold text-red-200 hover:bg-primary/25 disabled:opacity-40"
                        >
                          <Trash2 className="h-3 w-3" /> Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Reset PIN Modal */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <form onSubmit={handleResetPin} className="card w-full max-w-sm space-y-4 p-6">
            <div className="space-y-1">
              <h3 className="font-display text-2xl font-bold text-white">Reset PIN</h3>
              <p className="text-sm text-text-muted">
                Set a new 4–6 digit PIN for <strong className="text-white">{resetTarget.name}</strong>
                {resetTarget.username ? ` (@${resetTarget.username})` : ""}.
              </p>
            </div>
            <input
              type="text"
              inputMode="numeric"
              pattern="\d{4,6}"
              required
              autoFocus
              className="input-field font-mono tracking-[0.35em]"
              placeholder="New PIN"
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="btn-secondary text-sm px-4 py-2"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === resetTarget._id}
                className="btn-primary text-sm px-5 py-2"
              >
                Save PIN
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}
