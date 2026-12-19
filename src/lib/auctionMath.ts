import type { BidLadderTier, LeagueSettings } from "./types";

export function roundCr(value: number): number {
  return Math.round(value * 100) / 100;
}

export function getIncrementForAmount(amount: number, ladder: BidLadderTier[]): number {
  for (const tier of ladder) {
    if (tier.upTo === null || amount < tier.upTo) {
      return tier.increment;
    }
  }
  return ladder[ladder.length - 1]?.increment ?? 0.5;
}

export function getNextValidBid(
  currentBid: number,
  bidCount: number,
  basePrice: number,
  ladder: BidLadderTier[]
): number {
  if (bidCount === 0 || currentBid === 0) {
    return roundCr(basePrice);
  }
  const inc = getIncrementForAmount(currentBid, ladder);
  return roundCr(currentBid + inc);
}

export function getMaxSafeBid(
  budgetRemaining: number,
  squadCount: number,
  settings: Pick<LeagueSettings, "minSquad" | "defaultBasePrice">
): number {
  const slotsStillNeededAfterThis = Math.max(0, settings.minSquad - (squadCount + 1));
  const reserve = roundCr(slotsStillNeededAfterThis * settings.defaultBasePrice);
  return Math.max(0, roundCr(budgetRemaining - reserve));
}

export function canAffordBid(
  amount: number,
  budgetRemaining: number,
  squadCount: number,
  settings: Pick<LeagueSettings, "minSquad" | "defaultBasePrice">
): boolean {
  const slotsStillNeededAfterThis = Math.max(0, settings.minSquad - (squadCount + 1));
  const reserve = roundCr(slotsStillNeededAfterThis * settings.defaultBasePrice);
  return roundCr(budgetRemaining - amount) >= reserve - 1e-6;
}

export function formatCr(amount: number): string {
  return `${roundCr(amount).toFixed(2)} Cr`;
}

const FRANCHISE_MAP: Record<string, string> = {
  "mumbai indians": "MI",
  mi: "MI",
  "royal challengers bangalore": "RCB",
  "royal challengers bengaluru": "RCB",
  rcb: "RCB",
  "chennai super kings": "CSK",
  csk: "CSK",
  "kolkata knight riders": "KKR",
  kkr: "KKR",
  "sunrisers hyderabad": "SRH",
  srh: "SRH",
  "rajasthan royals": "RR",
  rr: "RR",
  "delhi capitals": "DC",
  "delhi daredevils": "DC",
  dc: "DC",
  "punjab kings": "PBKS",
  "kings xi punjab": "PBKS",
  pbks: "PBKS",
  "gujarat titans": "GT",
  gt: "GT",
  "lucknow super giants": "LSG",
  lsg: "LSG",
  "rising pune supergiant": "RPS",
  "rising pune supergiants": "RPS",
  "gujarat lions": "GL",
  "deccan chargers": "DEC",
  "pune warriors": "PWI",
  "kochi tuskers kerala": "KTK",
};

export function normalizeFranchise(name: string): string {
  const key = name.trim().toLowerCase();
  return FRANCHISE_MAP[key] ?? name.trim().toUpperCase().slice(0, 6);
}

export function normalizePlayerName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
