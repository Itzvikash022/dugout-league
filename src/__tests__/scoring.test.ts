import { describe, it, expect } from "vitest";
import { computeLeagueStandings, computePlayerMatchPoints } from "../lib/scoring";
import { DEFAULT_LEAGUE_SETTINGS, DEFAULT_SCORING_RULES, type ScoringRulesMap } from "../lib/types";

function zeroRulesWithWicket(wicketVal: number): ScoringRulesMap {
  const rules: ScoringRulesMap = JSON.parse(JSON.stringify(DEFAULT_SCORING_RULES));
  for (const k of Object.keys(rules) as Array<keyof ScoringRulesMap>) {
    rules[k].enabled = false;
  }
  rules.wicket.enabled = true;
  rules.wicket.value = wicketVal;
  return rules;
}

describe("Scoring Engine", () => {
  it("matches the exact PRD section 6.8 worked example (Team 1 = 75, Team 2 = 75, unowned = 25)", () => {
    const rules = zeroRulesWithWicket(25);
    const now = new Date();
    const res = computeLeagueStandings({
      league: { _id: "l1", settings: DEFAULT_LEAGUE_SETTINGS },
      members: [
        { _id: "m1", leagueId: "l1", userId: "u1", role: "admin", teamName: "Team 1", teamColor: "#fff", budgetRemaining: 50, squadCount: 2, ready: true, main11PlayerIds: ["pc"], main11LockedAt: now, joinedAt: now },
        { _id: "m2", leagueId: "l1", userId: "u2", role: "manager", teamName: "Team 2", teamColor: "#000", budgetRemaining: 50, squadCount: 1, ready: true, main11PlayerIds: [], main11LockedAt: now, joinedAt: now },
      ],
      players: [
        { _id: "pa", leagueId: "l1", name: "a", franchise: "MI", role: "Bowler", basePrice: 1, cricsheetId: "ca", mappingStatus: "mapped", active: true, createdAt: now },
        { _id: "pb", leagueId: "l1", name: "b", franchise: "MI", role: "Bowler", basePrice: 1, cricsheetId: "cb", mappingStatus: "mapped", active: true, createdAt: now },
        { _id: "pc", leagueId: "l1", name: "c", franchise: "MI", role: "Bowler", basePrice: 1, cricsheetId: "cc", mappingStatus: "mapped", active: true, createdAt: now },
        { _id: "pd", leagueId: "l1", name: "d", franchise: "MI", role: "Bowler", basePrice: 1, cricsheetId: "cd", mappingStatus: "mapped", active: true, createdAt: now },
      ],
      squadPlayers: [
        { _id: "s1", leagueId: "l1", userId: "u1", playerId: "pa", price: 1, round: 1, acquiredAt: now },
        { _id: "s2", leagueId: "l1", userId: "u1", playerId: "pc", price: 1, round: 1, acquiredAt: now },
        { _id: "s3", leagueId: "l1", userId: "u2", playerId: "pb", price: 1, round: 1, acquiredAt: now },
      ],
      matches: [
        { _id: "match1", season: "2026", date: "2026-04-01", venue: "V", teams: ["MI", "CSK"], outcome: { winner: "MI" }, sourceHash: "h", version: 1, ingestedAt: now },
      ],
      stats: [
        { _id: "st1", matchId: "match1", cricsheetPlayerId: "ca", name: "a", team: "MI", played: true, runs: 0, balls: 0, fours: 0, sixes: 0, dismissed: false, duck: false, wickets: 1, legalBalls: 24, runsConceded: 20, maidens: 0, dots: 0, wides: 0, noBalls: 0, catches: 0, stumpings: 0, runOuts: 0 },
        { _id: "st2", matchId: "match1", cricsheetPlayerId: "cb", name: "b", team: "MI", played: true, runs: 0, balls: 0, fours: 0, sixes: 0, dismissed: false, duck: false, wickets: 3, legalBalls: 24, runsConceded: 20, maidens: 0, dots: 0, wides: 0, noBalls: 0, catches: 0, stumpings: 0, runOuts: 0 },
        { _id: "st3", matchId: "match1", cricsheetPlayerId: "cc", name: "c", team: "MI", played: true, runs: 0, balls: 0, fours: 0, sixes: 0, dismissed: false, duck: false, wickets: 1, legalBalls: 24, runsConceded: 20, maidens: 0, dots: 0, wides: 0, noBalls: 0, catches: 0, stumpings: 0, runOuts: 0 },
        { _id: "st4", matchId: "match1", cricsheetPlayerId: "cd", name: "d", team: "MI", played: true, runs: 0, balls: 0, fours: 0, sixes: 0, dismissed: false, duck: false, wickets: 1, legalBalls: 24, runsConceded: 20, maidens: 0, dots: 0, wides: 0, noBalls: 0, catches: 0, stumpings: 0, runOuts: 0 },
      ],
      rules,
    });

    const t1 = res.standings.find((t) => t.teamName === "Team 1")!;
    const t2 = res.standings.find((t) => t.teamName === "Team 2")!;
    const unowned = res.unownedPlayers.find((p) => p.name === "d")!;

    expect(t1.totalPoints).toBe(75);
    expect(t2.totalPoints).toBe(75);
    expect(unowned.basePoints).toBe(25);
  });

  it("awards highest tier milestone and haul only (not cumulative)", () => {
    const out = computePlayerMatchPoints(
      {
        played: true,
        runs: 102,
        balls: 60,
        fours: 0,
        sixes: 0,
        dismissed: false,
        duck: false,
        wickets: 5,
        legalBalls: 24,
        runsConceded: 20,
        maidens: 0,
        dots: 0,
        wides: 0,
        noBalls: 0,
        catches: 0,
        stumpings: 0,
        runOuts: 0,
      },
      DEFAULT_SCORING_RULES
    );
    expect(out.breakdown.milestone100).toBe(16);
    expect(out.breakdown.milestone50).toBeUndefined();
    expect(out.breakdown.milestone25).toBeUndefined();
    expect(out.breakdown.haul5).toBe(16);
    expect(out.breakdown.haul3).toBeUndefined();
  });
});
