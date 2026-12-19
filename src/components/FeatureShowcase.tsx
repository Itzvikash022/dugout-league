"use client";

import { motion } from "framer-motion";
import {
  Gavel,
  Trophy,
  SlidersHorizontal,
  Flame,
  ShieldCheck,
  Zap,
  Users,
  BarChart3,
} from "lucide-react";

const FEATURES = [
  {
    icon: Gavel,
    title: "Server-Authoritative Auction",
    desc: "Atomic MongoDB transactions, live countdowns, skip votes, Round 2 nominations, and spectator mode.",
    accent: "text-primary bg-primary/15 border-primary/30",
    tag: "Realtime",
  },
  {
    icon: Trophy,
    title: "Locked 2X Main 11",
    desc: "Pick 11 from your squad once. Double points across every match, even retroactively.",
    accent: "text-tertiary bg-tertiary/15 border-tertiary/30",
    tag: "Strategy",
  },
  {
    icon: SlidersHorizontal,
    title: "Editable Scoring Engine",
    desc: "Change any rule value or toggle it off. Preview standings before saving, re-score instantly.",
    accent: "text-secondary bg-secondary/15 border-secondary/30",
    tag: "Flexible",
  },
  {
    icon: Flame,
    title: "Regret View & H2H",
    desc: "See unowned players tearing it up, who got away, costliest flops, and head-to-head matchups.",
    accent: "text-emerald-400 bg-emerald-500/15 border-emerald-400/30",
    tag: "Analytics",
  },
];

const HIGHLIGHTS = [
  { icon: ShieldCheck, label: "Zero real money · Private friend leagues" },
  { icon: Users, label: "2 to 12 managers per auction room" },
  { icon: Zap, label: "Official Cricsheet match stats sync" },
  { icon: BarChart3, label: "Instant retroactive recalculation" },
];

export function FeatureShowcase() {
  return (
    <section
      id="features"
      className="relative border-t border-white/10 bg-bg py-20 md:py-24"
    >
      <div className="mx-auto max-w-[1280px] px-4 md:px-6 space-y-12">
        <motion.div
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.3 }}
          transition={{ duration: 0.45 }}
          className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between"
        >
          <div className="space-y-2 max-w-2xl">
            <span className="inline-flex items-center gap-1.5 rounded-pill border border-secondary/35 bg-secondary/10 px-3 py-1 text-[11px] font-bold uppercase tracking-widest text-secondary">
              Built For Auction Night
            </span>
            <h2 className="font-display text-4xl font-bold tracking-tight text-white md:text-5xl">
              Everything Your League Needs
            </h2>
            <p className="text-sm text-text-muted md:text-base">
              No spreadsheets, no manual math, no disputes. Every bid, lock, and
              match point runs from one verifiable engine.
            </p>
          </div>
        </motion.div>

        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((feature, index) => {
            const Icon = feature.icon;
            return (
              <motion.article
                key={feature.title}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.4, delay: index * 0.06 }}
                className="group relative flex flex-col gap-4 rounded-2xl border border-white/10 bg-surface-lowest/90 p-6 transition hover:-translate-y-1 hover:border-white/20 hover:bg-surface-low/90"
              >
                <div className="flex items-center justify-between">
                  <div
                    className={`flex h-11 w-11 items-center justify-center rounded-xl border ${feature.accent}`}
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-text-dim">
                    {feature.tag}
                  </span>
                </div>
                <div className="space-y-2">
                  <h3 className="font-display text-2xl font-bold leading-tight text-white">
                    {feature.title}
                  </h3>
                  <p className="text-sm leading-relaxed text-text-muted">
                    {feature.desc}
                  </p>
                </div>
              </motion.article>
            );
          })}
        </div>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.4 }}
          transition={{ duration: 0.4 }}
          className="grid gap-3 rounded-2xl border border-white/10 bg-surface-lowest/70 p-4 sm:grid-cols-2 lg:grid-cols-4 md:p-5"
        >
          {HIGHLIGHTS.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.label}
                className="flex items-center gap-2.5 text-xs font-medium text-text-muted"
              >
                <Icon className="h-4 w-4 shrink-0 text-secondary" />
                <span>{item.label}</span>
              </div>
            );
          })}
        </motion.div>
      </div>
    </section>
  );
}
