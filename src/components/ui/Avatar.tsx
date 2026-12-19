interface AvatarProps {
  name: string;
  color?: string;
  size?: "sm" | "md";
}

export function Avatar({ name, color = "#2563EB", size = "md" }: AvatarProps) {
  const initials = (name || "?")
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
  const dim = size === "sm" ? "h-7 w-7 text-[11px]" : "h-9 w-9 text-xs";
  return (
    <span
      style={{ backgroundColor: color }}
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white select-none ${dim}`}
    >
      {initials || "?"}
    </span>
  );
}
