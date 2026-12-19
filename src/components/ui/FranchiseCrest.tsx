"use client";

import { useState } from "react";
import { getFranchiseMeta } from "@/lib/franchises";

interface FranchiseCrestProps {
  code: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}

const SECONDARY_COLORS: Record<string, string> = {
  MI: "#D4AF37",
  RCB: "#D4AF37",
  CSK: "#00529B",
  KKR: "#F5C518",
  SRH: "#1A1A1A",
  RR: "#1E3A8A",
  DC: "#EF4444",
  PBKS: "#CBD5E1",
  GT: "#D4AF37",
  LSG: "#F97316",
};

const SIZE_MAP = {
  sm: "h-8 w-8 text-[10px]",
  md: "h-11 w-11 text-xs",
  lg: "h-14 w-14 text-sm",
};

export function FranchiseCrest({ code, size = "md", className = "" }: FranchiseCrestProps) {
  const meta = getFranchiseMeta(code);
  const secondary = SECONDARY_COLORS[meta.code] ?? "#FFFFFF";
  const [logoFailed, setLogoFailed] = useState(false);

  if (!logoFailed) {
    return (
      <span
        aria-label={meta.name}
        className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-surface-low/60 select-none ${SIZE_MAP[size]} ${className}`}
      >
        <img
          src={`/teams/${meta.code}.png`}
          alt={meta.name}
          onError={() => setLogoFailed(true)}
          className="h-full w-full object-contain p-0.5"
        />
      </span>
    );
  }

  return (
    <span
      aria-label={meta.name}
      className={`relative inline-flex shrink-0 items-center justify-center select-none ${SIZE_MAP[size]} ${className}`}
    >
      <svg viewBox="0 0 64 64" className="absolute inset-0 h-full w-full" aria-hidden="true">
        <path
          d="M32 3L56 12V30C56 46 45 56 32 61C19 56 8 46 8 30V12L32 3Z"
          fill={meta.accent}
          stroke={secondary}
          strokeWidth="3.5"
        />
        <path
          d="M32 8L50 15V29C50 42 41 50 32 54"
          fill="rgba(255,255,255,0.08)"
        />
      </svg>
      <span
        style={{ color: meta.onAccent }}
        className="relative z-10 font-display font-bold tracking-tight leading-none"
      >
        {meta.code}
      </span>
    </span>
  );
}
