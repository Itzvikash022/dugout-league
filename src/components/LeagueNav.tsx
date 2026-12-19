"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Trophy, Gavel, Users, CalendarDays, Shield, Bell, LayoutGrid, Search, Shirt } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { CommandPalette } from "./ui/CommandPalette";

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
  const [searchOpen, setSearchOpen] = useState(false);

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
        setCanSeeAdmin(Boolean(me.user.isSuperAdmin || lg.myMembership?.role === "admin"));
      })
      .catch(() => {
        if (active) router.replace("/");
      });
    return () => {
      active = false;
    };
  }, [router, leagueId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const links = [
    { href: base, label: "Board", icon: Trophy },
    { href: `${base}/lobby`, label: "Lobby", icon: LayoutGrid },
    { href: `${base}/auction`, label: "Auction", icon: Gavel },
    { href: `${base}/teams`, label: "Teams", icon: Shirt },
    { href: `${base}/squad`, label: "Squad", icon: Users },
    { href: `${base}/matches`, label: "Matches", icon: CalendarDays },
    ...(canSeeAdmin ? [{ href: `${base}/admin`, label: "Admin", icon: Shield }] : []),
  ];

  const isActive = (href: string) =>
    href === base ? pathname === base : pathname.startsWith(href);

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-outline-subtle bg-bg/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1280px] items-center justify-between gap-4 px-4 py-3 md:px-6">
          <Link href={base} className="flex items-center gap-2.5 shrink-0">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary font-display text-base font-bold text-white">
              DL
            </span>
            <div className="leading-tight">
              <div className="font-display text-lg font-bold tracking-tight text-text-main truncate max-w-[150px] md:max-w-[240px]">
                {leagueName || "Dugout League"}
              </div>
              {leagueStatus && (
                <div className="text-[11px] font-medium text-secondary">
                  {leagueStatus.replace("_", " ").toLowerCase()}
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
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Search players and teams"
              className="inline-flex h-9 items-center gap-2 rounded-pill border border-outline-subtle bg-surface-low px-3 text-xs text-text-muted hover:text-text-main"
            >
              <Search className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">Search</span>
              <kbd className="hidden lg:inline rounded bg-surface-mid px-1.5 py-0.5 text-[10px] font-mono text-text-dim">
                ⌘K
              </kbd>
            </button>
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

      <CommandPalette leagueId={leagueId} open={searchOpen} onClose={() => setSearchOpen(false)} />

      {/* Mobile bottom tab bar: Home, Auction, Teams, Squad, Matches */}
      <nav className="fixed bottom-0 left-0 right-0 z-40 flex items-center justify-around border-t border-outline-subtle bg-surface-lowest/95 px-2 py-1.5 backdrop-blur md:hidden">
        {[
          { href: base, label: "Home", icon: Trophy },
          { href: `${base}/auction`, label: "Auction", icon: Gavel },
          { href: `${base}/teams`, label: "Teams", icon: Shirt },
          { href: `${base}/squad`, label: "Squad", icon: Users },
          { href: `${base}/matches`, label: "Matches", icon: CalendarDays },
        ].map((l) => {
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
