import Link from "next/link";
import { ArrowRight, ChevronDown, Sparkles } from "lucide-react";
import { HomeHeader } from "@/components/HomeHeader";
import { DemoAuctionDeck } from "@/components/DemoAuctionDeck";
import { FeatureShowcase } from "@/components/FeatureShowcase";

export default function HomePage() {
  return (
    <main className="min-h-screen bg-bg text-text-main overflow-x-clip">
      <HomeHeader />

      {/* Full-Viewport Hero Section */}
      <section className="relative flex min-h-[100svh] w-full flex-col justify-center overflow-hidden pt-20 pb-12">
        {/* Blurred Looping Video Background */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <video
            autoPlay
            loop
            muted
            playsInline
            preload="auto"
            poster="/images/hero-stadium.png"
            aria-hidden="true"
            className="h-full w-full scale-105 object-cover opacity-45 blur-[4px]"
          >
            <source src="/videos/hero-stadium.mp4" type="video/mp4" />
          </video>
          <div className="absolute inset-0 bg-gradient-to-b from-bg/75 via-bg/55 to-bg" />
          <div className="absolute inset-0 bg-gradient-to-r from-bg/90 via-bg/45 to-bg/70" />
          <div className="absolute -left-24 top-1/4 h-72 w-72 rounded-full bg-primary/15 blur-[120px]" />
          <div className="absolute -right-24 bottom-1/4 h-80 w-80 rounded-full bg-secondary/15 blur-[130px]" />
        </div>

        {/* Hero Content */}
        <div className="relative z-10 mx-auto grid w-full max-w-[1280px] gap-12 px-4 md:grid-cols-12 md:items-center md:gap-8 md:px-6">
          <div className="space-y-6 md:col-span-6 lg:col-span-6">
            <span className="badge border border-primary/40 bg-primary/15 px-3 py-1 text-[11px] uppercase tracking-widest text-primary backdrop-blur-sm">
              <Sparkles className="h-3.5 w-3.5" />
              Private Friend Leagues · Zero Real Money
            </span>

            <h1 className="font-display text-5xl font-bold leading-[0.94] tracking-tight text-white sm:text-6xl lg:text-7xl">
              Bid Under The <span className="text-primary">Floodlights.</span>
              <br />
              Rule The <span className="text-secondary">Season.</span>
            </h1>

            <p className="max-w-xl text-base leading-relaxed text-text-muted md:text-lg">
              Run a realtime IPL-style auction with 2 to 12 friends, lock a 2X
              Main 11, and track points recalculated straight from official
              Cricsheet stats.
            </p>

            <div className="pt-2">
              <Link
                href="/leagues"
                className="btn-primary px-8 py-3.5 text-base shadow-xl shadow-primary/25"
              >
                Create or Join League
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>

          <div className="md:col-span-6 lg:col-span-6 py-4">
            <DemoAuctionDeck />
          </div>
        </div>

        {/* Scroll hint */}
        <a
          href="#features"
          aria-label="Scroll to features"
          className="absolute bottom-5 left-1/2 z-10 hidden -translate-x-1/2 flex-col items-center gap-1 text-[11px] font-medium uppercase tracking-widest text-text-dim transition hover:text-white md:flex"
        >
          <span>Explore</span>
          <ChevronDown className="h-4 w-4 animate-bounce" />
        </a>
      </section>

      {/* Scrollable Feature Cards Below */}
      <FeatureShowcase />
    </main>
  );
}
