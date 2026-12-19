import type {
  LeagueDoc,
  MatchDoc,
  MembershipDoc,
  PlayerDoc,
  PlayerMatchStatsBase,
  PlayerMatchStatsDoc,
  RuleKey,
  RulePreset,
  ScoringRulesMap,
  SquadPlayerDoc,
} from "./types";
import { DEFAULT_SCORING_RULES } from "./types";

export interface PointComputationResult {
  total: number;
  breakdown: Partial<Record<RuleKey, number>>;
}

export function mergeOverrides(stats: PlayerMatchStatsDoc): PlayerMatchStatsBase {
  if (!stats.overrides) return stats;
  return {
    played: stats.overrides.played ?? stats.played,
    runs: stats.overrides.runs ?? stats.runs,
    balls: stats.overrides.balls ?? stats.balls,
    fours: stats.overrides.fours ?? stats.fours,
    sixes: stats.overrides.sixes ?? stats.sixes,
    dismissed: stats.overrides.dismissed ?? stats.dismissed,
    dismissalKind: stats.overrides.dismissalKind ?? stats.dismissalKind,
    duck: stats.overrides.duck ?? stats.duck,
    wickets: stats.overrides.wickets ?? stats.wickets,
    legalBalls: stats.overrides.legalBalls ?? stats.legalBalls,
    runsConceded: stats.overrides.runsConceded ?? stats.runsConceded,
    maidens: stats.overrides.maidens ?? stats.maidens,
    dots: stats.overrides.dots ?? stats.dots,
    wides: stats.overrides.wides ?? stats.wides,
    noBalls: stats.overrides.noBalls ?? stats.noBalls,
    catches: stats.overrides.catches ?? stats.catches,
    stumpings: stats.overrides.stumpings ?? stats.stumpings,
    runOuts: stats.overrides.runOuts ?? stats.runOuts,
    teamWon: stats.overrides.teamWon ?? stats.teamWon,
  };
}

/**
 * Pure scoring engine with zero I/O.
 * Milestones (25/50/75/100) and haul bonuses (3/4/5) award ONLY the highest tier reached.
 */
export function computePlayerMatchPoints(
  rawStats: PlayerMatchStatsBase,
  rules: ScoringRulesMap
): PointComputationResult {
  const breakdown: Partial<Record<RuleKey, number>> = {};

  const apply = (key: RuleKey, amount: number) => {
    if (!amount) return;
    breakdown[key] = (breakdown[key] ?? 0) + amount;
  };

  if (rules.playingXI?.enabled && rawStats.played) {
    apply("playingXI", rules.playingXI.value);
  }
  if (rules.teamWin?.enabled && rawStats.played && rawStats.teamWon) {
    apply("teamWin", rules.teamWin.value);
  }

  // Batting
  if (rules.run?.enabled && rawStats.runs > 0) {
    apply("run", rawStats.runs * rules.run.value);
  }
  if (rules.four?.enabled && rawStats.fours > 0) {
    apply("four", rawStats.fours * rules.four.value);
  }
  if (rules.six?.enabled && rawStats.sixes > 0) {
    apply("six", rawStats.sixes * rules.six.value);
  }

  // Milestones: highest tier reached only
  if (rawStats.runs >= 100 && rules.milestone100?.enabled) {
    apply("milestone100", rules.milestone100.value);
  } else if (rawStats.runs >= 75 && rules.milestone75?.enabled) {
    apply("milestone75", rules.milestone75.value);
  } else if (rawStats.runs >= 50 && rules.milestone50?.enabled) {
    apply("milestone50", rules.milestone50.value);
  } else if (rawStats.runs >= 25 && rules.milestone25?.enabled) {
    apply("milestone25", rules.milestone25.value);
  }

  if (rules.duck?.enabled && rawStats.duck) {
    apply("duck", rules.duck.value);
  }
  if (rules.dismissed?.enabled && rawStats.dismissed) {
    apply("dismissed", rules.dismissed.value);
  }

  if (rules.strikeRateBand?.enabled && rawStats.balls >= 10) {
    const sr = (rawStats.runs / rawStats.balls) * 100;
    if (sr >= 170) apply("strikeRateBand", rules.strikeRateBand.value * 3);
    else if (sr >= 150) apply("strikeRateBand", rules.strikeRateBand.value * 2);
    else if (sr >= 130) apply("strikeRateBand", rules.strikeRateBand.value);
    else if (sr < 70) apply("strikeRateBand", -rules.strikeRateBand.value * 3);
    else if (sr < 90) apply("strikeRateBand", -rules.strikeRateBand.value * 2);
    else if (sr < 110) apply("strikeRateBand", -rules.strikeRateBand.value);
  }

  // Bowling
  if (rules.wicket?.enabled && rawStats.wickets > 0) {
    apply("wicket", rawStats.wickets * rules.wicket.value);
  }

  // Haul bonuses: highest tier reached only
  if (rawStats.wickets >= 5 && rules.haul5?.enabled) {
    apply("haul5", rules.haul5.value);
  } else if (rawStats.wickets >= 4 && rules.haul4?.enabled) {
    apply("haul4", rules.haul4.value);
  } else if (rawStats.wickets >= 3 && rules.haul3?.enabled) {
    apply("haul3", rules.haul3.value);
  }

  if (rules.maiden?.enabled && rawStats.maidens > 0) {
    apply("maiden", rawStats.maidens * rules.maiden.value);
  }
  if (rules.dotBall?.enabled && rawStats.dots > 0) {
    apply("dotBall", rawStats.dots * rules.dotBall.value);
  }
  if (rules.wide?.enabled && rawStats.wides > 0) {
    apply("wide", rawStats.wides * rules.wide.value);
  }
  if (rules.noBall?.enabled && rawStats.noBalls > 0) {
    apply("noBall", rawStats.noBalls * rules.noBall.value);
  }

  if (rules.economyBand?.enabled && rawStats.legalBalls >= 12) {
    const overs = rawStats.legalBalls / 6;
    const econ = rawStats.runsConceded / overs;
    if (econ <= 5) apply("economyBand", rules.economyBand.value * 3);
    else if (econ <= 6.5) apply("economyBand", rules.economyBand.value * 2);
    else if (econ <= 7.5) apply("economyBand", rules.economyBand.value);
    else if (econ >= 12) apply("economyBand", -rules.economyBand.value * 3);
    else if (econ >= 10.5) apply("economyBand", -rules.economyBand.value * 2);
    else if (econ >= 9.5) apply("economyBand", -rules.economyBand.value);
  }

  // Fielding
  if (rules.catch?.enabled && rawStats.catches > 0) {
    apply("catch", rawStats.catches * rules.catch.value);
  }
  if (rules.stumping?.enabled && rawStats.stumpings > 0) {
    apply("stumping", rawStats.stumpings * rules.stumping.value);
  }
  if (rules.runOut?.enabled && rawStats.runOuts > 0) {
    apply("runOut", rawStats.runOuts * rules.runOut.value);
  }

  let total = 0;
  for (const val of Object.values(breakdown)) {
    total += val ?? 0;
  }

  return { total: Math.round(total * 100) / 100, breakdown };
}

export function getPresetRules(preset: RulePreset): ScoringRulesMap {
  const base: ScoringRulesMap = JSON.parse(JSON.stringify(DEFAULT_SCORING_RULES));
  if (preset === "batter") {
    base.run.value = 1.5;
    base.four.value = 2;
    base.six.value = 4;
    base.milestone50.value = 12;
    base.milestone100.value = 24;
    base.wicket.value = 20;
  } else if (preset === "bowler") {
    base.wicket.value = 30;
    base.haul3.value = 6;
    base.haul4.value = 12;
    base.haul5.value = 20;
    base.maiden.value = 16;
    base.dotBall.value = 2;
  }
  return base;
}

export interface PlayerStandingEntry {
  playerId: string;
  cricsheetId: string | null;
  name: string;
  franchise: string;
  role: PlayerDoc["role"];
  ownerId: string | null;
  ownerTeamName: string | null;
  price: number | null;
  isMain11: boolean;
  basePoints: number;
  teamPoints: number;
  matchesPlayed: number;
  runs: number;
  wickets: number;
  catches: number;
  pointsPerCr: number;
  categoryPoints: { batting: number; bowling: number; fielding: number; general: number };
  perMatch: Array<{
    matchId: string;
    date: string;
    basePoints: number;
    breakdown: Partial<Record<RuleKey, number>>;
  }>;
}

export interface TeamStandingEntry {
  rank: number;
  previousRank: number;
  rankDelta: number;
  userId: string;
  teamName: string;
  teamColor: string;
  totalPoints: number;
  lastMatchPoints: number;
  gapToLeader: number;
  main11Points: number;
  totalWickets: number;
  totalRuns: number;
  squadCount: number;
  budgetRemaining: number;
  budgetSpent: number;
  pointsPerCr: number;
  categoryPoints: { batting: number; bowling: number; fielding: number; general: number };
  perMatch: Array<{ matchId: string; date: string; matchPoints: number; cumulativePoints: number }>;
  bestBuy: PlayerStandingEntry | null;
  worstBuy: PlayerStandingEntry | null;
}

export interface LeagueStandingsResult {
  standings: TeamStandingEntry[];
  players: PlayerStandingEntry[];
  unownedPlayers: Array<PlayerStandingEntry & { wouldHaveRankByTeam: Record<string, number> }>;
  matchCount: number;
  lastMatchId: string | null;
}

function sumCategory(
  breakdown: Partial<Record<RuleKey, number>>,
  rules: ScoringRulesMap
): { batting: number; bowling: number; fielding: number; general: number } {
  const cats = { batting: 0, bowling: 0, fielding: 0, general: 0 };
  for (const [k, v] of Object.entries(breakdown)) {
    const key = k as RuleKey;
    const cat = rules[key]?.category ?? "general";
    cats[cat] += v ?? 0;
  }
  return cats;
}

export function computeLeagueStandings(input: {
  league: Pick<LeagueDoc, "_id" | "settings">;
  members: MembershipDoc[];
  players: PlayerDoc[];
  squadPlayers: SquadPlayerDoc[];
  matches: MatchDoc[];
  stats: PlayerMatchStatsDoc[];
  rules: ScoringRulesMap;
}): LeagueStandingsResult {
  const { league, members, players, squadPlayers, matches, stats, rules } = input;
  const includeSuperOvers = league.settings.includeSuperOvers;

  const sortedMatches = [...matches].sort((a, b) => a.date.localeCompare(b.date) || a._id.localeCompare(b._id));
  const matchMap = new Map(sortedMatches.map((m) => [m._id, m]));
  const lastMatchId = sortedMatches[sortedMatches.length - 1]?._id ?? null;

  const memberMap = new Map(members.map((m) => [m.userId, m]));
  const squadByPlayer = new Map(squadPlayers.map((s) => [s.playerId, s]));

  // Map cricsheetId -> stats[]
  const statsByCricId = new Map<string, PlayerMatchStatsDoc[]>();
  for (const st of stats) {
    if (st.isSuperOver && !includeSuperOvers) continue;
    const arr = statsByCricId.get(st.cricsheetPlayerId) ?? [];
    arr.push(st);
    statsByCricId.set(st.cricsheetPlayerId, arr);
  }

  const playerEntries: PlayerStandingEntry[] = players.map((p) => {
    const sq = squadByPlayer.get(p._id) ?? null;
    const owner = sq ? memberMap.get(sq.userId) ?? null : null;
    const isMain11 = owner ? owner.main11PlayerIds.includes(p._id) : false;

    const pStats = p.cricsheetId ? statsByCricId.get(p.cricsheetId) ?? [] : [];
    let basePoints = 0;
    let matchesPlayed = 0;
    let runs = 0;
    let wickets = 0;
    let catches = 0;
    const catTotals = { batting: 0, bowling: 0, fielding: 0, general: 0 };
    const perMatch: PlayerStandingEntry["perMatch"] = [];

    for (const st of pStats) {
      const m = matchMap.get(st.matchId);
      if (!m) continue;
      // Abandoned / no result matches score nothing
      if (m.outcome?.result && m.outcome.result.toLowerCase() === "no result") {
        continue;
      }
      const eff = mergeOverrides(st);
      const winner = m.outcome?.winner ?? (league.settings.countSuperOverWinner ? m.outcome?.eliminator : undefined);
      const teamWon = winner ? st.team.toLowerCase() === winner.toLowerCase() : false;
      const computed = computePlayerMatchPoints({ ...eff, teamWon }, rules);
      basePoints += computed.total;
      if (eff.played) matchesPlayed += 1;
      runs += eff.runs;
      wickets += eff.wickets;
      catches += eff.catches;
      const c = sumCategory(computed.breakdown, rules);
      catTotals.batting += c.batting;
      catTotals.bowling += c.bowling;
      catTotals.fielding += c.fielding;
      catTotals.general += c.general;
      perMatch.push({
        matchId: st.matchId,
        date: m.date,
        basePoints: computed.total,
        breakdown: computed.breakdown,
      });
    }

    perMatch.sort((a, b) => a.date.localeCompare(b.date));
    const multiplier = isMain11 ? 2 : 1;
    const teamPoints = sq ? Math.round(basePoints * multiplier * 100) / 100 : 0;
    const price = sq?.price ?? null;
    const pointsPerCr = price && price > 0 ? Math.round((teamPoints / price) * 100) / 100 : 0;

    return {
      playerId: p._id,
      cricsheetId: p.cricsheetId,
      name: p.name,
      franchise: p.franchise,
      role: p.role,
      ownerId: sq?.userId ?? null,
      ownerTeamName: owner?.teamName ?? null,
      price,
      isMain11,
      basePoints: Math.round(basePoints * 100) / 100,
      teamPoints,
      matchesPlayed,
      runs,
      wickets,
      catches,
      pointsPerCr,
      categoryPoints: catTotals,
      perMatch,
    };
  });

  const activeManagers = members.filter((m) => m.role !== "spectator" || squadPlayers.some((s) => s.userId === m.userId));

  const teamEntries: TeamStandingEntry[] = activeManagers.map((m) => {
    const owned = playerEntries.filter((p) => p.ownerId === m.userId);
    let totalPoints = 0;
    let main11Points = 0;
    let totalWickets = 0;
    let totalRuns = 0;
    let budgetSpent = 0;
    const catTotals = { batting: 0, bowling: 0, fielding: 0, general: 0 };
    const matchPointMap = new Map<string, number>();

    for (const p of owned) {
      const mult = p.isMain11 ? 2 : 1;
      totalPoints += p.teamPoints;
      if (p.isMain11) main11Points += p.teamPoints;
      totalWickets += p.wickets;
      totalRuns += p.runs;
      budgetSpent += p.price ?? 0;
      catTotals.batting += p.categoryPoints.batting * mult;
      catTotals.bowling += p.categoryPoints.bowling * mult;
      catTotals.fielding += p.categoryPoints.fielding * mult;
      catTotals.general += p.categoryPoints.general * mult;

      for (const pm of p.perMatch) {
        matchPointMap.set(pm.matchId, (matchPointMap.get(pm.matchId) ?? 0) + pm.basePoints * mult);
      }
    }

    let running = 0;
    const perMatch = sortedMatches.map((mat) => {
      const mp = Math.round((matchPointMap.get(mat._id) ?? 0) * 100) / 100;
      running = Math.round((running + mp) * 100) / 100;
      return { matchId: mat._id, date: mat.date, matchPoints: mp, cumulativePoints: running };
    });

    const lastMatchPoints = perMatch[perMatch.length - 1]?.matchPoints ?? 0;
    const sortedByValue = [...owned].sort((a, b) => b.pointsPerCr - a.pointsPerCr);
    const bestBuy = sortedByValue[0] ?? null;
    const worstBuy = owned.length > 0 ? [...owned].sort((a, b) => a.pointsPerCr - b.pointsPerCr)[0] : null;

    return {
      rank: 0,
      previousRank: 0,
      rankDelta: 0,
      userId: m.userId,
      teamName: m.teamName,
      teamColor: m.teamColor,
      totalPoints: Math.round(totalPoints * 100) / 100,
      lastMatchPoints,
      gapToLeader: 0,
      main11Points: Math.round(main11Points * 100) / 100,
      totalWickets,
      totalRuns,
      squadCount: m.squadCount,
      budgetRemaining: m.budgetRemaining,
      budgetSpent: Math.round(budgetSpent * 100) / 100,
      pointsPerCr: budgetSpent > 0 ? Math.round((totalPoints / budgetSpent) * 100) / 100 : 0,
      categoryPoints: catTotals,
      perMatch,
      bestBuy,
      worstBuy,
    };
  });

  const tb = league.settings.tiebreaker;
  const sortTeams = (a: TeamStandingEntry, b: TeamStandingEntry, ptsA: number, ptsB: number) => {
    if (ptsB !== ptsA) return ptsB - ptsA;
    if (tb === "wickets" && b.totalWickets !== a.totalWickets) return b.totalWickets - a.totalWickets;
    if (tb === "runs" && b.totalRuns !== a.totalRuns) return b.totalRuns - a.totalRuns;
    if (b.main11Points !== a.main11Points) return b.main11Points - a.main11Points;
    if (b.totalWickets !== a.totalWickets) return b.totalWickets - a.totalWickets;
    return a.teamName.localeCompare(b.teamName);
  };

  teamEntries.sort((a, b) => sortTeams(a, b, a.totalPoints, b.totalPoints));

  const prevRanked = [...teamEntries].sort((a, b) =>
    sortTeams(a, b, a.totalPoints - a.lastMatchPoints, b.totalPoints - b.lastMatchPoints)
  );
  const prevRankMap = new Map(prevRanked.map((t, i) => [t.userId, i + 1]));

  const leaderPts = teamEntries[0]?.totalPoints ?? 0;
  teamEntries.forEach((t, idx) => {
    t.rank = idx + 1;
    t.previousRank = prevRankMap.get(t.userId) ?? idx + 1;
    t.rankDelta = t.previousRank - t.rank;
    t.gapToLeader = Math.round((leaderPts - t.totalPoints) * 100) / 100;
  });

  const unownedPlayers = playerEntries
    .filter((p) => p.ownerId === null)
    .sort((a, b) => b.basePoints - a.basePoints)
    .map((p) => {
      const wouldHaveRankByTeam: Record<string, number> = {};
      for (const t of teamEntries) {
        const boosted = t.totalPoints + p.basePoints;
        const higher = teamEntries.filter((other) => other.userId !== t.userId && other.totalPoints > boosted).length;
        wouldHaveRankByTeam[t.userId] = higher + 1;
      }
      return { ...p, wouldHaveRankByTeam };
    });

  return {
    standings: teamEntries,
    players: playerEntries,
    unownedPlayers,
    matchCount: sortedMatches.length,
    lastMatchId,
  };
}

// In-memory memoization keyed by (leagueId, rulesVersion, statsVersion)
const standingsCache = new Map<string, LeagueStandingsResult>();

export function getCachedStandings(
  leagueId: string,
  rulesVersion: number,
  statsVersion: number
): LeagueStandingsResult | undefined {
  return standingsCache.get(`${leagueId}:${rulesVersion}:${statsVersion}`);
}

export function setCachedStandings(
  leagueId: string,
  rulesVersion: number,
  statsVersion: number,
  result: LeagueStandingsResult
): void {
  if (standingsCache.size > 100) {
    const firstKey = standingsCache.keys().next().value;
    if (firstKey) standingsCache.delete(firstKey);
  }
  standingsCache.set(`${leagueId}:${rulesVersion}:${statsVersion}`, result);
}

export function clearStandingsCache(leagueId?: string): void {
  if (!leagueId) {
    standingsCache.clear();
    return;
  }
  for (const key of standingsCache.keys()) {
    if (key.startsWith(`${leagueId}:`)) {
      standingsCache.delete(key);
    }
  }
}
