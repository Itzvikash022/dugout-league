"use client";

import { useState } from "react";
import { getFranchiseMeta } from "@/lib/franchises";

interface FranchiseCrestProps {
  code: string;
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
}

const FRAME_CONFIG: Record<string, { bg: string; ring: string }> = {
  MI: { bg: "linear-gradient(145deg, #0D2B52 0%, #071930 100%)", ring: "#D4AF37" },
  RCB: { bg: "linear-gradient(145deg, #2A0A12 0%, #140508 100%)", ring: "#D4AF37" },
  CSK: { bg: "linear-gradient(145deg, #2E2503 0%, #181302 100%)", ring: "#FACC15" },
  KKR: { bg: "linear-gradient(145deg, #24103B 0%, #130820 100%)", ring: "#F5C518" },
  SRH: { bg: "linear-gradient(145deg, #2D1206 0%, #160903 100%)", ring: "#F97316" },
  RR: { bg: "linear-gradient(145deg, #F8FAFC 0%, #FCE7F3 100%)", ring: "#EC4899" },
  DC: { bg: "linear-gradient(145deg, #F8FAFC 0%, #DBEAFE 100%)", ring: "#2563EB" },
  PBKS: { bg: "linear-gradient(145deg, #2D0B0E 0%, #170506 100%)", ring: "#E2E8F0" },
  GT: { bg: "linear-gradient(145deg, #062530 0%, #03141A 100%)", ring: "#D4AF37" },
  LSG: { bg: "linear-gradient(145deg, #F8FAFC 0%, #E0F2FE 100%)", ring: "#06B6D4" },
};

const SIZE_MAP = {
  sm: "h-8 w-8 p-1 rounded-lg",
  md: "h-12 w-12 p-1.5 rounded-xl",
  lg: "h-16 w-16 p-2 rounded-2xl",
  xl: "h-20 w-20 p-2.5 rounded-2xl",
};

export function FranchiseCrest({ code, size = "md", className = "" }: FranchiseCrestProps) {
  const meta = getFranchiseMeta(code);
  const frame = FRAME_CONFIG[meta.code] ?? {
    bg: meta.accentSoft,
    ring: meta.accent,
  };
  const [logoFailed, setLogoFailed] = useState(false);

  if (!logoFailed) {
    return (
      <span
        aria-label={meta.name}
        style={{
          background: frame.bg,
          borderColor: frame.ring,
          boxShadow: `0 4px 12px rgba(0,0,0,0.28), inset 0 1px 0 rgba(255,255,255,0.12)`,
        }}
        className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden border select-none ${SIZE_MAP[size]} ${className}`}
      >
        <img
          src={`/teams/${meta.code}.svg`}
          alt={meta.name}
          onError={() => setLogoFailed(true)}
          className="h-full w-full object-contain drop-shadow-sm"
        />
      </span>
    );
  }

  return (
    <span
      aria-label={meta.name}
      style={{ backgroundColor: meta.accent, color: meta.onAccent }}
      className={`inline-flex shrink-0 items-center justify-center font-display font-bold select-none ${SIZE_MAP[size]} ${className}`}
    >
      {meta.code}
    </span>
  );
}
