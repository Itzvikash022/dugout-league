export interface FranchiseMeta {
  code: string;
  name: string;
  shortName: string;
  city: string;
  accent: string;
  accentSoft: string;
  onAccent: string;
}

export const FRANCHISES: FranchiseMeta[] = [
  { code: "MI", name: "Mumbai Indians", shortName: "Mumbai", city: "Mumbai", accent: "#0078D4", accentSoft: "rgba(0,120,212,0.16)", onAccent: "#FFFFFF" },
  { code: "RCB", name: "Royal Challengers Bengaluru", shortName: "Bengaluru", city: "Bengaluru", accent: "#E11D48", accentSoft: "rgba(225,29,72,0.16)", onAccent: "#FFFFFF" },
  { code: "CSK", name: "Chennai Super Kings", shortName: "Chennai", city: "Chennai", accent: "#EAB308", accentSoft: "rgba(234,179,8,0.16)", onAccent: "#1F1700" },
  { code: "KKR", name: "Kolkata Knight Riders", shortName: "Kolkata", city: "Kolkata", accent: "#9333EA", accentSoft: "rgba(147,51,234,0.16)", onAccent: "#FFFFFF" },
  { code: "SRH", name: "Sunrisers Hyderabad", shortName: "Hyderabad", city: "Hyderabad", accent: "#F97316", accentSoft: "rgba(249,115,22,0.16)", onAccent: "#FFFFFF" },
  { code: "RR", name: "Rajasthan Royals", shortName: "Rajasthan", city: "Jaipur", accent: "#EC4899", accentSoft: "rgba(236,72,153,0.16)", onAccent: "#FFFFFF" },
  { code: "DC", name: "Delhi Capitals", shortName: "Delhi", city: "New Delhi", accent: "#2563EB", accentSoft: "rgba(37,99,235,0.16)", onAccent: "#FFFFFF" },
  { code: "PBKS", name: "Punjab Kings", shortName: "Punjab", city: "Mohali", accent: "#DC2626", accentSoft: "rgba(220,38,38,0.16)", onAccent: "#FFFFFF" },
  { code: "GT", name: "Gujarat Titans", shortName: "Gujarat", city: "Ahmedabad", accent: "#0D9488", accentSoft: "rgba(13,148,136,0.16)", onAccent: "#FFFFFF" },
  { code: "LSG", name: "Lucknow Super Giants", shortName: "Lucknow", city: "Lucknow", accent: "#06B6D4", accentSoft: "rgba(6,182,212,0.16)", onAccent: "#04222B" },
];

export const FRANCHISE_MAP = new Map(FRANCHISES.map((f) => [f.code, f]));

export function getFranchiseMeta(code: string): FranchiseMeta {
  return (
    FRANCHISE_MAP.get(code.toUpperCase()) ?? {
      code: code.toUpperCase(),
      name: code.toUpperCase(),
      shortName: code.toUpperCase(),
      city: "",
      accent: "#64748B",
      accentSoft: "rgba(100,116,139,0.16)",
      onAccent: "#FFFFFF",
    }
  );
}

export function isOverseasPlayer(nationality?: string | null): boolean {
  if (!nationality) return false;
  const n = nationality.trim().toLowerCase();
  return n !== "" && n !== "india" && n !== "indian" && n !== "ind";
}
