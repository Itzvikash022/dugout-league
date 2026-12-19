import { cols, getMetaStatsVersion } from "../lib/db";
import {
  computeLeagueStandings,
  getCachedStandings,
  setCachedStandings,
  type LeagueStandingsResult,
} from "../lib/scoring";
import { DEFAULT_SCORING_RULES, type ScoringRulesMap } from "../lib/types";

export async function getCurrentRules(leagueId: string): Promise<{ version: number; rules: ScoringRulesMap }> {
  const latest = await cols().scoringRules.find({ leagueId }).sort({ version: -1 }).limit(1).next();
  if (latest) {
    return { version: latest.version, rules: latest.rules };
  }
  return { version: 1, rules: DEFAULT_SCORING_RULES };
}

export async function getLeagueStandings(
  leagueId: string,
  overrideRules?: ScoringRulesMap
): Promise<LeagueStandingsResult & { rulesVersion: number; statsVersion: number; lastIngestedAt: string | null }> {
  const c = cols();
  const league = await c.leagues.findOne({ _id: leagueId });
  if (!league) throw new Error("League not found");

  const meta = await getMetaStatsVersion();
  const rulesInfo = overrideRules ? { version: -1, rules: overrideRules } : await getCurrentRules(leagueId);

  if (!overrideRules) {
    const cached = getCachedStandings(leagueId, rulesInfo.version, meta.statsVersion);
    if (cached) {
      return {
        ...cached,
        rulesVersion: rulesInfo.version,
        statsVersion: meta.statsVersion,
        lastIngestedAt: meta.lastIngestedAt ? meta.lastIngestedAt.toISOString() : null,
      };
    }
  }

  const [members, players, squadPlayers, matches, stats] = await Promise.all([
    c.memberships.find({ leagueId }).toArray(),
    c.players.find({ leagueId, active: true }).toArray(),
    c.squadPlayers.find({ leagueId }).toArray(),
    c.matches.find({}).toArray(),
    c.playerMatchStats.find({}).toArray(),
  ]);

  const result = computeLeagueStandings({
    league,
    members,
    players,
    squadPlayers,
    matches,
    stats,
    rules: rulesInfo.rules,
  });

  if (!overrideRules) {
    setCachedStandings(leagueId, rulesInfo.version, meta.statsVersion, result);
  }

  return {
    ...result,
    rulesVersion: rulesInfo.version,
    statsVersion: meta.statsVersion,
    lastIngestedAt: meta.lastIngestedAt ? meta.lastIngestedAt.toISOString() : null,
  };
}

/** Pre-warm standings cache right after ingestion or a rule change. */
export async function precomputeLeagueStandings(leagueId: string): Promise<void> {
  await getLeagueStandings(leagueId).catch(() => {});
}

export async function precomputeActiveLeaguesStandings(): Promise<void> {
  const leagues = await cols()
    .leagues.find({ status: { $in: ["SEASON", "AUCTION_CLOSED"] } }, { projection: { _id: 1 } })
    .toArray();
  await Promise.all(leagues.map((l) => precomputeLeagueStandings(l._id)));
}
