import { getFranchiseMeta } from "@/lib/franchises";

interface FranchiseCrestProps {
  code: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}

const SIZE_MAP = {
  sm: "h-7 w-7 text-[10px]",
  md: "h-10 w-10 text-xs",
  lg: "h-14 w-14 text-base",
};

export function FranchiseCrest({ code, size = "md", className = "" }: FranchiseCrestProps) {
  const meta = getFranchiseMeta(code);
  return (
    <span
      aria-label={meta.name}
      style={{
        backgroundColor: meta.accent,
        color: meta.onAccent,
        boxShadow: `inset 0 -2px 0 rgba(0,0,0,0.22)`,
      }}
      className={`inline-flex shrink-0 items-center justify-center rounded-lg font-display font-bold tracking-tight select-none ${SIZE_MAP[size]} ${className}`}
    >
      {meta.code}
    </span>
  );
}
