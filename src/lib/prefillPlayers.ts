import { nanoid } from "nanoid";
import { cols } from "./db";
import { normalizeFranchise } from "./auctionMath";
import type { PlayerDoc, PlayerRole } from "./types";

const IPL_TEAMS = ["MI", "CSK", "RCB", "KKR", "SRH", "RR", "DC", "PBKS", "GT", "LSG"];

interface AggPlayer {
  _id: string; // cricsheetPlayerId
  name: string;
  team: string;
  matches: number;
  runs: number;
  balls: number;
  wickets: number;
  legalBalls: number;
  stumpings: number;
  catches: number;
}

function inferRole(p: AggPlayer): PlayerRole {
  if (p.stumpings > 0) return "Wicketkeeper";
  if (p.legalBalls >= 48 && p.runs >= 100) return "All-rounder";
  if (p.legalBalls >= 24 || p.wickets >= 2) return "Bowler";
  return "Batter";
}

function inferBasePrice(p: AggPlayer, defaultBase: number): number {
  const impact = p.runs + p.wickets * 25 + p.matches * 10;
  if (impact >= 550) return 2.0;
  if (impact >= 320) return 1.5;
  if (impact >= 180) return 1.0;
  if (impact >= 80) return 0.5;
  return Math.max(0.2, defaultBase);
}

/**
 * Prefills up to `perTeam` (default 25) real IPL players per franchise from
 * Cricsheet-ingested `playerMatchStats` in MongoDB, skipping players already
 * present in the league (matched by cricsheetId).
 */
export async function prefillLeaguePlayersFromCricsheet(options: {
  leagueId: string;
  perTeam?: number;
  season?: string;
}): Promise<{ added: number; skipped: number; byTeam: Record<string, number>; seasonUsed: string | null }> {
  const { leagueId, perTeam = 25 } = options;
  const c = cols();

  const league = await c.leagues.findOne({ _id: leagueId });
  if (!league) throw new Error("League not found.");
  const defaultBase = league.settings.defaultBasePrice ?? 0.2;

  // Determine which season(s) to pull from (default: latest available season)
  let seasonUsed: string | null = options.season ?? null;
  if (!seasonUsed) {
    const latestMatch = await c.matches
      .find({ _id: { $not: /^demo_/ } })
      .sort({ season: -1, date: -1 })
      .limit(1)
      .toArray();
    seasonUsed = latestMatch[0]?.season ?? null;
  }

  const matchFilter = seasonUsed ? { season: seasonUsed } : {};
  const matches = await c.matches.find(matchFilter, { projection: { _id: 1, date: 1 } }).toArray();
  const matchIds = matches.map((m) => m._id);

  if (matchIds.length === 0) {
    return { added: 0, skipped: 0, byTeam: {}, seasonUsed };
  }

  const agg = await c.playerMatchStats
    .aggregate<AggPlayer>([
      { $match: { matchId: { $in: matchIds }, isSuperOver: { $ne: true } } },
      { $sort: { matchId: -1 } },
      {
        $group: {
          _id: "$cricsheetPlayerId",
          name: { $first: "$name" },
          team: { $first: "$team" },
          matches: { $sum: 1 },
          runs: { $sum: "$runs" },
          balls: { $sum: "$balls" },
          wickets: { $sum: "$wickets" },
          legalBalls: { $sum: "$legalBalls" },
          stumpings: { $sum: "$stumpings" },
          catches: { $sum: "$catches" },
        },
      },
    ])
    .toArray();

  // Existing active players in league (avoid duplicates)
  const existing = await c.players
    .find({ leagueId, active: true }, { projection: { cricsheetId: 1, franchise: 1 } })
    .toArray();
  const existingCricIds = new Set(existing.map((e) => e.cricsheetId).filter(Boolean) as string[]);
  const existingTeamCounts = new Map<string, number>();
  for (const e of existing) {
    const f = normalizeFranchise(e.franchise);
    existingTeamCounts.set(f, (existingTeamCounts.get(f) ?? 0) + 1);
  }

  // Group candidates by normalized IPL franchise
  const grouped = new Map<string, AggPlayer[]>();
  for (const p of agg) {
    const franchise = normalizeFranchise(p.team);
    if (!IPL_TEAMS.includes(franchise)) continue;
    const list = grouped.get(franchise) ?? [];
    list.push({ ...p, team: franchise });
    grouped.set(franchise, list);
  }

  const toInsert: PlayerDoc[] = [];
  const byTeam: Record<string, number> = {};
  let skipped = 0;
  const now = new Date();

  for (const team of IPL_TEAMS) {
    const candidates = (grouped.get(team) ?? []).sort((a, b) => {
      const scoreA = a.matches * 50 + a.runs + a.wickets * 25;
      const scoreB = b.matches * 50 + b.runs + b.wickets * 25;
      return scoreB - scoreA;
    });

    const currentCount = existingTeamCounts.get(team) ?? 0;
    const slotsLeft = Math.max(0, perTeam - currentCount);
    let teamAdded = 0;

    for (const p of candidates) {
      if (existingCricIds.has(p._id)) {
        skipped += 1;
        continue;
      }
      if (teamAdded >= slotsLeft) break;

      toInsert.push({
        _id: nanoid(12),
        leagueId,
        name: p.name,
        franchise: team,
        role: inferRole(p),
        basePrice: inferBasePrice(p, defaultBase),
        cricsheetId: p._id,
        mappingStatus: "mapped",
        active: true,
        createdAt: now,
      });
      existingCricIds.add(p._id);
      teamAdded += 1;
    }

    byTeam[team] = currentCount + teamAdded;
  }

  if (toInsert.length > 0) {
    await c.players.insertMany(toInsert);
  }

  return { added: toInsert.length, skipped, byTeam, seasonUsed };
}
