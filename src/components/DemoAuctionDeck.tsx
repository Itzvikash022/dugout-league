"use client";

import { useState } from "react";
import { Swiper, SwiperSlide } from "swiper/react";
import { EffectCards, Autoplay, Navigation, Keyboard } from "swiper/modules";
import type { Swiper as SwiperType } from "swiper";
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Gavel,
  Radio,
  Sparkles,
  TrendingUp,
  UserCheck,
  Zap,
} from "lucide-react";

import "swiper/css";
import "swiper/css/effect-cards";

interface DemoLotCard {
  id: string;
  lot: string;
  round: string;
  name: string;
  role: string;
  franchise: string;
  franchiseBadge: string;
  accentBar: string;
  image: string;
  currentBid: string;
  basePrice: string;
  leader: string;
  timerSec: number;
  timerPct: number;
  stats: { label: string; value: string; tone: string }[];
  bidsCount: number;
}

const DEMO_CARDS: DemoLotCard[] = [
  {
    id: "opener",
    lot: "LOT 14",
    round: "ROUND 1",
    name: "Star Opener",
    role: "BATTER",
    franchise: "MI",
    franchiseBadge: "bg-blue-500/20 text-blue-300 border-blue-400/40",
    accentBar: "from-blue-500 via-sky-400 to-cyan-300",
    image: "/images/player-batter.png",
    currentBid: "14.50 Cr",
    basePrice: "2.00 Cr",
    leader: "Aarav's XI",
    timerSec: 7,
    timerPct: 70,
    bidsCount: 19,
    stats: [
      { label: "Avg", value: "44.8", tone: "text-secondary" },
      { label: "Strike Rate", value: "148.2", tone: "text-tertiary" },
      { label: "2X Cap", value: "Ready", tone: "text-primary" },
    ],
  },
  {
    id: "pacer",
    lot: "LOT 15",
    round: "ROUND 1",
    name: "Yorker King",
    role: "BOWLER",
    franchise: "RCB",
    franchiseBadge: "bg-red-500/20 text-red-300 border-red-400/40",
    accentBar: "from-red-500 via-rose-400 to-amber-300",
    image: "/images/player-bowler.png",
    currentBid: "12.75 Cr",
    basePrice: "2.00 Cr",
    leader: "Rohan Royals",
    timerSec: 4,
    timerPct: 40,
    bidsCount: 15,
    stats: [
      { label: "Wickets", value: "24", tone: "text-secondary" },
      { label: "Economy", value: "6.85", tone: "text-tertiary" },
      { label: "Death Ov", value: "142kph", tone: "text-primary" },
    ],
  },
  {
    id: "allrounder",
    lot: "LOT 16",
    round: "ROUND 1",
    name: "Power All-Rounder",
    role: "ALL-ROUNDER",
    franchise: "CSK",
    franchiseBadge: "bg-yellow-500/20 text-yellow-200 border-yellow-400/40",
    accentBar: "from-yellow-400 via-amber-400 to-orange-400",
    image: "/images/player-allrounder.png",
    currentBid: "16.25 Cr",
    basePrice: "2.00 Cr",
    leader: "Vikram Blasters",
    timerSec: 9,
    timerPct: 90,
    bidsCount: 24,
    stats: [
      { label: "Runs", value: "412", tone: "text-secondary" },
      { label: "Wickets", value: "16", tone: "text-tertiary" },
      { label: "Impact", value: "9.4", tone: "text-primary" },
    ],
  },
  {
    id: "keeper",
    lot: "LOT 17",
    round: "ROUND 1",
    name: "Clutch Finisher",
    role: "WICKETKEEPER",
    franchise: "KKR",
    franchiseBadge: "bg-purple-500/20 text-purple-200 border-purple-400/40",
    accentBar: "from-purple-500 via-fuchsia-400 to-amber-300",
    image: "/images/player-keeper.png",
    currentBid: "11.00 Cr",
    basePrice: "1.50 Cr",
    leader: "Dev Strikers",
    timerSec: 6,
    timerPct: 60,
    bidsCount: 12,
    stats: [
      { label: "Finishes", value: "11", tone: "text-secondary" },
      { label: "Stumpings", value: "14", tone: "text-tertiary" },
      { label: "Death SR", value: "176.4", tone: "text-primary" },
    ],
  },
  {
    id: "spinner",
    lot: "LOT 18",
    round: "ROUND 1",
    name: "Mystery Spinner",
    role: "BOWLER",
    franchise: "GT",
    franchiseBadge: "bg-teal-500/20 text-teal-200 border-teal-400/40",
    accentBar: "from-teal-400 via-cyan-400 to-blue-400",
    image: "/images/player-bowler.png",
    currentBid: "9.50 Cr",
    basePrice: "1.50 Cr",
    leader: "Kabir Titans",
    timerSec: 8,
    timerPct: 80,
    bidsCount: 11,
    stats: [
      { label: "Wickets", value: "21", tone: "text-secondary" },
      { label: "Economy", value: "6.42", tone: "text-tertiary" },
      { label: "Dot %", value: "43%", tone: "text-primary" },
    ],
  },
];

export function DemoAuctionDeck() {
  const [activeIndex, setActiveIndex] = useState(0);
  const [swiperRef, setSwiperRef] = useState<SwiperType | null>(null);

  return (
    <div className="relative mx-auto w-full max-w-[440px] px-4 sm:px-6 lg:max-w-[470px]">
      <Swiper
        effect="cards"
        grabCursor
        modules={[EffectCards, Autoplay, Navigation, Keyboard]}
        keyboard={{ enabled: true }}
        autoplay={{
          delay: 4200,
          disableOnInteraction: true,
          pauseOnMouseEnter: true,
        }}
        cardsEffect={{
          perSlideOffset: 10,
          perSlideRotate: 4,
          rotate: true,
          slideShadows: true,
        }}
        onSwiper={setSwiperRef}
        onSlideChange={(s) => setActiveIndex(s.activeIndex)}
        className="w-full select-none !overflow-visible"
      >
        {DEMO_CARDS.map((card) => (
          <SwiperSlide key={card.id} className="rounded-2xl">
            <div className="relative overflow-hidden rounded-2xl border border-white/15 bg-[#0f1623]/95 shadow-[0_24px_70px_-15px_rgba(0,0,0,0.85)] backdrop-blur-xl">
              {/* Top franchise accent bar */}
              <div className={`h-1.5 w-full bg-gradient-to-r ${card.accentBar}`} />

              <div className="p-5 sm:p-6 space-y-5">
                {/* Header row */}
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-pill border border-emerald-400/35 bg-emerald-500/15 px-3 py-1 text-[11px] font-bold tracking-wider text-emerald-300">
                    <Radio className="h-3 w-3 animate-pulse" />
                    LIVE DEMO
                  </span>
                  <span className="font-mono text-xs font-medium tracking-wider text-text-dim">
                    {card.round} · {card.lot}
                  </span>
                </div>

                {/* Player profile block */}
                <div className="flex items-center gap-4 sm:gap-5">
                  <div className="relative shrink-0">
                    <img
                      src={card.image}
                      alt={card.name}
                      className="h-28 w-28 sm:h-32 sm:w-32 rounded-xl border border-white/15 object-cover shadow-lg"
                    />
                    <span className="absolute -bottom-2 -right-2 inline-flex items-center gap-1 rounded-pill border border-white/15 bg-bg px-2 py-0.5 font-mono text-[10px] font-bold text-tertiary shadow">
                      <Sparkles className="h-2.5 w-2.5" />
                      {card.bidsCount} bids
                    </span>
                  </div>

                  <div className="min-w-0 flex-1 space-y-2">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-pill border px-2.5 py-0.5 text-[11px] font-bold tracking-wider ${card.franchiseBadge}`}
                    >
                      {card.franchise} · {card.role}
                    </span>
                    <h2 className="truncate font-display text-3xl sm:text-4xl font-bold leading-none text-white">
                      {card.name}
                    </h2>
                    <div className="flex items-center gap-1.5 text-xs text-text-muted">
                      <UserCheck className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                      <span className="truncate">
                        Leading: <strong className="text-white">{card.leader}</strong>
                      </span>
                    </div>
                  </div>
                </div>

                {/* Bid panel */}
                <div className="rounded-xl border border-white/10 bg-surface-low/90 p-3.5 space-y-2.5">
                  <div className="flex items-end justify-between gap-2">
                    <div>
                      <div className="text-[10px] font-semibold uppercase tracking-widest text-text-dim">
                        Current Bid
                      </div>
                      <div className="font-mono text-2xl sm:text-3xl font-bold leading-tight text-tertiary tabular-nums">
                        {card.currentBid}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-[10px] font-semibold uppercase tracking-widest text-text-dim">
                        Base Price
                      </div>
                      <div className="font-mono text-sm font-semibold text-text-muted tabular-nums">
                        {card.basePrice}
                      </div>
                    </div>
                  </div>

                  {/* Countdown progress */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="inline-flex items-center gap-1 text-text-muted">
                        <Clock className="h-3 w-3 text-primary" />
                        Reset Timer
                      </span>
                      <span className="font-mono font-bold text-primary tabular-nums">
                        00:0{card.timerSec}s
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-primary to-amber-400"
                        style={{ width: `${card.timerPct}%` }}
                      />
                    </div>
                  </div>
                </div>

                {/* Stats strip */}
                <div className="grid grid-cols-3 gap-2.5 text-center">
                  {card.stats.map((st) => (
                    <div
                      key={st.label}
                      className="rounded-lg border border-white/5 bg-surface-low/80 px-2 py-2.5"
                    >
                      <div className={`font-mono text-lg font-bold leading-tight tabular-nums ${st.tone}`}>
                        {st.value}
                      </div>
                      <div className="mt-0.5 text-[11px] text-text-dim">{st.label}</div>
                    </div>
                  ))}
                </div>

                {/* Mock quick actions bar */}
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-text-muted">
                    <TrendingUp className="h-3.5 w-3.5 text-secondary" />
                    Swipe card to preview next lot
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-pill bg-primary/20 border border-primary/40 px-3 py-1 text-xs font-bold text-primary">
                    <Gavel className="h-3.5 w-3.5" />
                    +0.25 Cr
                  </span>
                </div>
              </div>
            </div>
          </SwiperSlide>
        ))}
      </Swiper>

      {/* Deck controls */}
      <div className="mt-5 flex items-center justify-between px-1">
        <div className="flex items-center gap-1.5">
          {DEMO_CARDS.map((card, idx) => (
            <button
              key={card.id}
              type="button"
              onClick={() => swiperRef?.slideTo(idx)}
              aria-label={`View lot ${card.name}`}
              className={`h-1.5 rounded-full transition-all ${
                idx === activeIndex
                  ? "w-6 bg-primary"
                  : "w-1.5 bg-white/25 hover:bg-white/45"
              }`}
            />
          ))}
          <span className="ml-2 inline-flex items-center gap-1 font-mono text-[11px] text-text-dim">
            <Zap className="h-3 w-3 text-tertiary" />
            {activeIndex + 1}/{DEMO_CARDS.length}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => swiperRef?.slidePrev()}
            aria-label="Previous lot card"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-surface-mid/80 text-text-muted transition hover:border-white/30 hover:text-white"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => swiperRef?.slideNext()}
            aria-label="Next lot card"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-surface-mid/80 text-text-muted transition hover:border-white/30 hover:text-white"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
