import Link from "next/link";
import { Gavel, Trophy, Sliders, Flame, ArrowRight } from "lucide-react";

export default function HomePage() {
  return (
    <main className="min-h-screen bg-bg text-text-main">
      {/* Top Broadcast Bar */}
      <header className="border-b border-outline-subtle bg-bg/90 backdrop-blur">
        <div className="mx-auto flex max-w-[1280px] items-center justify-between px-4 py-4 md:px-6">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-primary font-display text-xl font-bold text-white">
              DL
            </span>
            <span className="font-display text-2xl font-bold tracking-tight">
              DUGOUT LEAGUE
            </span>
          </div>
          <div className="flex items-center gap-3">
            <Link href="/auth" className="btn-secondary text-sm">
              Sign in
            </Link>
            <Link href="/leagues" className="btn-primary text-sm">
              Enter Hub <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="relative overflow-hidden border-b border-outline-subtle">
        <div className="absolute inset-0">
          <img
            src="/images/hero-stadium.png"
            alt="Night cricket stadium under floodlights"
            className="h-full w-full object-cover opacity-25"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-bg via-bg/80 to-bg/40" />
        </div>

        <div className="relative mx-auto grid max-w-[1280px] gap-10 px-4 py-16 md:grid-cols-12 md:items-center md:px-6 md:py-24">
          <div className="md:col-span-7 space-y-6">
            <span className="badge bg-primary/15 text-primary border border-primary/40 uppercase">
              Private Friend Leagues · Zero Real Money
            </span>
            <h1 className="font-display text-5xl font-bold leading-[0.95] tracking-tight md:text-7xl">
              Bid Under The <span className="text-primary">Floodlights.</span>
              <br />
              Rule The <span className="text-secondary">Season.</span>
            </h1>
            <p className="max-w-xl text-base text-text-muted md:text-lg">
              Run a realtime IPL-style auction with 2 to 12 friends, lock a 2X Main 11,
              and track points recalculated straight from official Cricsheet stats.
            </p>
            <div className="flex flex-wrap gap-3 pt-2">
              <Link href="/leagues" className="btn-primary px-7 text-base">
                Create or Join League
              </Link>
              <Link href="/auth" className="btn-secondary px-7 text-base">
                Sign in with Email
              </Link>
            </div>
          </div>

          <div className="md:col-span-5">
            <div className="card p-5 space-y-4 bg-surface-lowest/90 backdrop-blur">
              <div className="flex items-center justify-between">
                <span className="badge bg-success-container text-green-300">LIVE DEMO PREVIEW</span>
                <span className="font-mono text-xs text-text-dim">ROUND 1 · LOT 14</span>
              </div>
              <div className="flex items-center gap-4">
                <img
                  src="/images/player-batter.png"
                  alt="Featured batter"
                  className="h-24 w-24 rounded-lg object-cover border border-outline-subtle"
                />
                <div>
                  <div className="badge bg-blue-600/20 text-blue-300 border border-blue-500/40 mb-1">MI · BATTER</div>
                  <h2 className="font-display text-3xl font-bold leading-none">Star Opener</h2>
                  <p className="mt-1 font-mono text-sm text-text-muted">Current Bid: <strong className="text-tertiary">14.50 Cr</strong></p>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2 pt-2 text-center">
                <div className="rounded-md bg-surface-low p-2.5">
                  <div className="font-mono text-lg font-bold text-secondary">2X</div>
                  <div className="text-[11px] text-text-dim">Main 11</div>
                </div>
                <div className="rounded-md bg-surface-low p-2.5">
                  <div className="font-mono text-lg font-bold text-tertiary">100 Cr</div>
                  <div className="text-[11px] text-text-dim">Default Purse</div>
                </div>
                <div className="rounded-md bg-surface-low p-2.5">
                  <div className="font-mono text-lg font-bold text-primary">10s</div>
                  <div className="text-[11px] text-text-dim">Bid Reset</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Feature Grid */}
      <section className="mx-auto max-w-[1280px] px-4 py-16 md:px-6">
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { icon: Gavel, title: "Server-Authoritative Auction", desc: "Atomic MongoDB transactions, live countdowns, skip votes, Round 2 nominations, and spectator mode." },
            { icon: Trophy, title: "Locked 2X Main 11", desc: "Pick 11 from your squad once. Double points across every match, even retroactively." },
            { icon: Sliders, title: "Editable Scoring Engine", desc: "Change any rule value or toggle it off. Preview standings before saving, re-score instantly." },
            { icon: Flame, title: "Regret View & H2H", desc: "See unowned players tearing it up, who got away, costliest flops, and head-to-head matchups." },
          ].map((f) => {
            const Icon = f.icon;
            return (
              <div key={f.title} className="card p-5 space-y-2.5">
                <Icon className="h-6 w-6 text-secondary" />
                <h3 className="font-display text-xl font-bold">{f.title}</h3>
                <p className="text-sm text-text-muted leading-relaxed">{f.desc}</p>
              </div>
            );
          })}
        </div>
      </section>
    </main>
  );
}
