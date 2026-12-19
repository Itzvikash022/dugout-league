"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, LogIn } from "lucide-react";

interface AuthUser {
  _id: string;
  email: string;
  name: string;
  avatarEmoji?: string;
  avatarColor?: string;
}

export function HomeHeader() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/me", { credentials: "include" })
      .then((res) => res.json())
      .then((data) => {
        if (active && data?.ok && data?.user) {
          setUser(data.user);
        }
      })
      .catch(() => {
        // Keep unauthenticated state on network error
      })
      .finally(() => {
        if (active) setChecked(true);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <header className="fixed inset-x-0 top-0 z-50 border-b border-white/10 bg-bg/55 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-[1280px] items-center justify-between px-4 md:px-6">
        <Link href="/" className="flex items-center gap-2.5 group">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-primary font-display text-xl font-bold text-white shadow-lg shadow-primary/25 transition-transform group-hover:scale-105">
            DL
          </span>
          <span className="font-display text-2xl font-bold tracking-tight text-white">
            DUGOUT LEAGUE
          </span>
        </Link>

        <div className="flex items-center gap-3 min-h-[44px]">
          {checked && user ? (
            <Link href="/leagues" className="btn-primary text-sm shadow-lg shadow-primary/25">
              Enter Hub <ArrowRight className="h-4 w-4" />
            </Link>
          ) : (
            <Link href="/auth" className="btn-secondary text-sm bg-surface-mid/80 backdrop-blur border-white/15 hover:bg-surface-high">
              <LogIn className="h-4 w-4" />
              Sign in
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
