"use client";

import { useEffect, useState, use } from "react";
import Link from "next/link";
import { Bell, CheckCheck } from "lucide-react";
import { LeagueNav } from "@/components/LeagueNav";
import { apiFetch } from "@/lib/api";

export default function NotificationsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [items, setItems] = useState<Array<{ _id: string; title: string; body: string; link?: string; read: boolean; at: string }>>([]);
  const [prefs, setPrefs] = useState({ auction: true, season: true, rules: true, system: true, dailyDigestTime: "21:00" });

  async function load() {
    const res = await apiFetch<{ ok: boolean; items: typeof items; prefs: typeof prefs }>("/api/notifications");
    if (res.ok) {
      setItems(res.items);
      setPrefs(res.prefs);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function markAllRead() {
    await apiFetch("/api/notifications/read", { method: "POST", body: JSON.stringify({}) });
    load();
  }

  async function savePrefs(next: typeof prefs) {
    setPrefs(next);
    await apiFetch("/api/notifications/prefs", { method: "PUT", body: JSON.stringify(next) });
  }

  return (
    <div className="min-h-screen bg-bg pb-20 md:pb-10">
      <LeagueNav leagueId={id} />
      <main className="mx-auto max-w-[1280px] px-4 py-6 md:px-6 space-y-6">
        <div className="flex items-center justify-between">
          <h1 className="font-display text-4xl font-bold flex items-center gap-2">
            <Bell className="h-7 w-7 text-secondary" /> Notifications
          </h1>
          <button onClick={markAllRead} className="btn-secondary text-xs px-4 py-2 min-h-[38px]">
            <CheckCheck className="h-4 w-4" /> Mark all read
          </button>
        </div>

        <div className="card p-5 flex flex-wrap gap-5 items-center text-sm">
          {(["auction", "season", "rules", "system"] as const).map((k) => (
            <label key={k} className="flex items-center gap-2 capitalize">
              <input
                type="checkbox"
                checked={prefs[k]}
                onChange={(e) => savePrefs({ ...prefs, [k]: e.target.checked })}
              />
              {k} alerts
            </label>
          ))}
        </div>

        <div className="space-y-2.5">
          {items.map((it) => (
            <div
              key={it._id}
              className={`card p-4 ${it.read ? "opacity-70" : "border-secondary/50"}`}
            >
              <div className="flex items-center justify-between">
                <h3 className="font-semibold">{it.title}</h3>
                <span className="font-mono text-xs text-text-dim">{new Date(it.at).toLocaleString()}</span>
              </div>
              <p className="text-sm text-text-muted mt-0.5">{it.body}</p>
              {it.link && (
                <Link href={it.link} className="text-xs font-semibold text-secondary underline mt-1.5 inline-block">
                  Open
                </Link>
              )}
            </div>
          ))}
          {items.length === 0 && <div className="card p-8 text-center text-text-dim">No notifications yet.</div>}
        </div>
      </main>
    </div>
  );
}
