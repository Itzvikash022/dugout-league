"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Trophy, Gavel, Users, CalendarDays, Scale, Shield, Bell, LayoutGrid } from "lucide-react";
import { apiFetch } from "@/lib/api";

interface LeagueNavProps {
  leagueId: string;
  leagueName?: string;
  leagueStatus?: string;
}

export function LeagueNav({ leagueId, leagueName, leagueStatus }: LeagueNavProps) {
  const pathname = usePathname();
  const router = useRouter();
  const base = `/leagues/${leagueId}`;
  const [canSeeAdmin, setCanSeeAdmin] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      apiFetch<{ ok: boolean; user: { _id: string; isSuperAdmin?: boolean } | null }>("/api/auth/me"),
      apiFetch<{ ok: boolean; myMembership?: { role: string } }>(`/api/leagues/${leagueId}`),
    ])
      .then(([me, lg]) => {
        if (!active) return;
        if (!me.user) {
          router.replace("/");
          return;
        }
        const admin = Boolean(me.user.isSuperAdmin || lg.myMembership?.role === "admin");
        setCanSeeAdmin(admin);
      })
      .catch(() => {
        if (active) router.replace("/");
      });
    return () => {
      active = false;
    };
  }, [router, leagueId]);

  const links = [
    { href: base, label: "Board", icon: Trophy },
    { href: `${base}/lobby`, label: "Lobby", icon: LayoutGrid },
    { href: `${base}/auction`, label: "Auction", icon: Gavel },
    { href: `${base}/squad`, label: "Squad", icon: Users },
    { href: `${base}/matches`, label: "Matches", icon: CalendarDays },
    { href: `${base}/regret`, label: "Regret", icon: Scale },
    ...(canSeeAdmin ? [{ href: `${base}/admin`, label: "Admin", icon: Shield }] : []),
  ];

  const isActive = (href: string) =>
    href === base ? pathname === base : pathname.startsWith(href);

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-outline-subtle bg-bg/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1280px] items-center justify-between gap-4 px-4 py-3 md:px-6">
          <Link href="/leagues" className="flex items-center gap-2.5 shrink-0">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary font-display text-lg font-bold text-white">
              DL
            </span>
            <div className="leading-tight">
              <div className="font-display text-lg font-bold tracking-tight text-text-main truncate max-w-[160px] md:max-w-[260px]">
                {leagueName || "Dugout League"}
              </div>
              {leagueStatus && (
                <div className="text-[10px] font-semibold uppercase tracking-wider text-secondary">
                  {leagueStatus.replace("_", " ")}
                </div>
              )}
            </div>
          </Link>

          <nav className="hidden md:flex items-center gap-1">
            {links.map((l) => {
              const Icon = l.icon;
              const active = isActive(l.href);
              return (
                <Link
                  key={l.href}
                  href={l.href}
                  className={`inline-flex items-center gap-1.5 rounded-pill px-3.5 py-2 text-sm font-semibold transition ${
                    active
                      ? "bg-primary/15 text-primary border border-primary/40"
                      : "text-text-muted hover:text-text-main hover:bg-surface-mid"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {l.label}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <Link
              href={`${base}/pool`}
              className="hidden sm:inline-flex rounded-pill border border-outline-subtle px-3 py-1.5 text-xs font-semibold text-text-muted hover:text-text-main"
            >
              Pool
            </Link>
            <Link
              href={`${base}/notifications`}
              aria-label="Notifications"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-outline-subtle bg-surface-low text-text-muted hover:text-text-main"
            >
              <Bell className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </header>

      {/* Mobile bottom nav */}
      <nav className="fixed bottom-0 left-0 right-0 z-40 flex items-center justify-around border-t border-outline-subtle bg-surface-lowest/95 px-2 py-1.5 backdrop-blur md:hidden">
        {links.slice(0, 5).map((l) => {
          const Icon = l.icon;
          const active = isActive(l.href);
          return (
            <Link
              key={l.href}
              href={l.href}
              className={`flex flex-col items-center gap-0.5 rounded-md px-2.5 py-1 text-[10px] font-semibold min-w-[54px] ${
                active ? "text-primary" : "text-text-dim"
              }`}
            >
              <Icon className="h-4 w-4" />
              {l.label}
            </Link>
          );
        })}
      </nav>
    </>
  );
}
