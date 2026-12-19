"use client";

import { ChevronDown } from "lucide-react";

export function ExploreScrollButton() {
  function handleClick() {
    const el = document.getElementById("features");
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-label="Scroll to features"
      className="absolute bottom-5 left-1/2 z-10 hidden -translate-x-1/2 flex-col items-center gap-1 text-[11px] font-medium uppercase tracking-widest text-text-dim transition hover:text-white md:flex"
    >
      <span>Explore</span>
      <ChevronDown className="h-4 w-4 animate-bounce" />
    </button>
  );
}
