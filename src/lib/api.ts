export async function apiFetch<T = Record<string, unknown>>(
  path: string,
  options?: RequestInit
): Promise<T> {
  const resp = await fetch(path, {
    ...options,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(options?.headers ?? {}),
    },
  });
  const data = await resp.json().catch(() => ({ ok: false, message: `HTTP ${resp.status}` }));
  if (!resp.ok && data.ok !== false) {
    throw new Error(data.message ?? `Request failed (${resp.status})`);
  }
  return data as T;
}

export function roleImage(role?: string): string {
  switch (role) {
    case "Bowler":
      return "/images/player-bowler.webp";
    case "All-rounder":
      return "/images/player-allrounder.webp";
    case "Wicketkeeper":
      return "/images/player-keeper.webp";
    default:
      return "/images/player-batter.webp";
  }
}

export function franchiseBadgeColor(code: string): string {
  const map: Record<string, string> = {
    MI: "bg-blue-600/20 text-blue-300 border-blue-500/40",
    RCB: "bg-red-600/20 text-red-300 border-red-500/40",
    CSK: "bg-yellow-500/20 text-yellow-300 border-yellow-400/40",
    KKR: "bg-purple-600/20 text-purple-300 border-purple-500/40",
    SRH: "bg-orange-600/20 text-orange-300 border-orange-500/40",
    RR: "bg-pink-600/20 text-pink-300 border-pink-500/40",
    DC: "bg-sky-600/20 text-sky-300 border-sky-500/40",
    PBKS: "bg-rose-600/20 text-rose-300 border-rose-500/40",
    GT: "bg-teal-600/20 text-teal-300 border-teal-500/40",
    LSG: "bg-cyan-600/20 text-cyan-300 border-cyan-500/40",
  };
  return map[code] ?? "bg-surface-mid text-text-muted border-outline-subtle";
}

export function formatCr(val: number | null | undefined): string {
  if (val === null || val === undefined) return "0.00 Cr";
  return `${(Math.round(val * 100) / 100).toFixed(2)} Cr`;
}
