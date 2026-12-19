import crypto from "crypto";
import { normalizeFranchise } from "../lib/auctionMath";
import type { MatchDoc, PlayerMatchStatsBase } from "../lib/types";

export interface CricsheetDelivery {
  batter: string;
  bowler: string;
  non_striker?: string;
  runs: {
    batter: number;
    extras: number;
    total: number;
  };
  extras?: {
    wides?: number;
    noballs?: number;
    byes?: number;
    legbyes?: number;
    penalty?: number;
  };
  wickets?: Array<{
    player_out: string;
    kind: string;
    fielders?: Array<{ name?: string; substitute?: boolean }>;
  }>;
}

export interface CricsheetInning {
  team: string;
  super_over?: boolean;
  overs: Array<{
    over: number;
    deliveries: CricsheetDelivery[];
  }>;
}

export interface CricsheetMatchJson {
  info: {
    season?: string | number;
    dates: string[];
    venue?: string;
    teams: string[];
    event?: { match_number?: number | string; stage?: string };
    outcome?: {
      winner?: string;
      result?: string;
      eliminator?: string;
      by?: { runs?: number; wickets?: number };
    };
    players?: Record<string, string[]>;
    registry?: {
      people?: Record<string, string>;
    };
  };
  innings: CricsheetInning[];
}

export interface ParsedMatchResult {
  match: MatchDoc;
  stats: Array<
    PlayerMatchStatsBase & {
      matchId: string;
      cricsheetPlayerId: string;
      name: string;
      team: string;
      isSuperOver: boolean;
    }
  >;
}

const NON_BOWLER_WICKETS = new Set([
  "run out",
  "retired hurt",
  "retired out",
  "obstructing the field",
  "timed out",
  "handled the ball",
]);

function makeEmptyStats(): PlayerMatchStatsBase {
  return {
    played: false,
    runs: 0,
    balls: 0,
    fours: 0,
    sixes: 0,
    dismissed: false,
    duck: false,
    wickets: 0,
    legalBalls: 0,
    runsConceded: 0,
    maidens: 0,
    dots: 0,
    wides: 0,
    noBalls: 0,
    catches: 0,
    stumpings: 0,
    runOuts: 0,
  };
}

export function hashSource(rawJson: string): string {
  return crypto.createHash("sha256").update(rawJson).digest("hex");
}

export function parseCricsheetMatch(
  matchId: string,
  json: CricsheetMatchJson,
  rawJson: string
): ParsedMatchResult {
  const registry = json.info.registry?.people ?? {};
  const getPlayerId = (name: string) => registry[name] ?? `name:${name.toLowerCase().trim()}`;

  const rawTeams = json.info.teams ?? [];
  const normTeams: [string, string] = [
    normalizeFranchise(rawTeams[0] ?? "UNK"),
    normalizeFranchise(rawTeams[1] ?? "UNK"),
  ];

  const winnerRaw = json.info.outcome?.winner;
  const eliminatorRaw = json.info.outcome?.eliminator;

  const match: MatchDoc = {
    _id: matchId,
    season: String(json.info.season ?? ""),
    date: json.info.dates?.[0] ?? "",
    venue: json.info.venue ?? "",
    teams: normTeams,
    matchNumber: json.info.event?.match_number !== undefined ? String(json.info.event.match_number) : undefined,
    stage: json.info.event?.stage,
    outcome: {
      winner: winnerRaw ? normalizeFranchise(winnerRaw) : undefined,
      result: json.info.outcome?.result,
      eliminator: eliminatorRaw ? normalizeFranchise(eliminatorRaw) : undefined,
      by: json.info.outcome?.by,
    },
    sourceHash: hashSource(rawJson),
    version: 1,
    ingestedAt: new Date(),
  };

  type Key = string; // `${isSuperOver ? "so" : "reg"}::${cricsheetId}`
  const map = new Map<
    Key,
    PlayerMatchStatsBase & {
      cricsheetPlayerId: string;
      name: string;
      team: string;
      isSuperOver: boolean;
    }
  >();

  const ensurePlayer = (name: string, teamRaw: string, isSuperOver: boolean) => {
    const id = getPlayerId(name);
    const key = `${isSuperOver ? "so" : "reg"}::${id}`;
    let entry = map.get(key);
    if (!entry) {
      entry = {
        ...makeEmptyStats(),
        cricsheetPlayerId: id,
        name,
        team: normalizeFranchise(teamRaw),
        isSuperOver,
      };
      map.set(key, entry);
    }
    return entry;
  };

  // Mark all listed XI players as played (regular match)
  const infoPlayers = json.info.players ?? {};
  for (const [teamRaw, names] of Object.entries(infoPlayers)) {
    for (const name of names) {
      const p = ensurePlayer(name, teamRaw, false);
      p.played = true;
    }
  }

  // Helper to figure out bowling team name for an inning
  const otherTeam = (battingTeam: string) =>
    rawTeams.find((t) => t !== battingTeam) ?? rawTeams[0] ?? "UNK";

  for (const inning of json.innings ?? []) {
    const isSuperOver = Boolean(inning.super_over);
    const batTeam = inning.team;
    const bowlTeam = otherTeam(batTeam);

    for (const overObj of inning.overs ?? []) {
      // Track runs conceded and legal balls per bowler in this over for maiden detection
      const bowlerOverStats = new Map<string, { legalBalls: number; runsConceded: number }>();

      for (const d of overObj.deliveries ?? []) {
        const wides = d.extras?.wides ?? 0;
        const noballs = d.extras?.noballs ?? 0;
        const isWide = wides > 0;
        const isNoBall = noballs > 0;
        const isLegal = !isWide && !isNoBall;

        // Batter (also marks Impact Players who bat as played)
        const batter = ensurePlayer(d.batter, batTeam, isSuperOver);
        batter.played = true;
        batter.runs += d.runs.batter;
        if (!isWide) batter.balls += 1;
        if (d.runs.batter === 4) batter.fours += 1;
        if (d.runs.batter === 6) batter.sixes += 1;

        if (d.non_striker) {
          const ns = ensurePlayer(d.non_striker, batTeam, isSuperOver);
          ns.played = true;
        }

        // Bowler (marks Impact Players who bowl as played)
        const bowler = ensurePlayer(d.bowler, bowlTeam, isSuperOver);
        bowler.played = true;
        const runsConcededThisBall = d.runs.batter + wides + noballs;
        bowler.runsConceded += runsConcededThisBall;
        if (isWide) bowler.wides += wides;
        if (isNoBall) bowler.noBalls += noballs;
        if (isLegal) {
          bowler.legalBalls += 1;
          if (runsConcededThisBall === 0) bowler.dots += 1;
        }

        const bos = bowlerOverStats.get(d.bowler) ?? { legalBalls: 0, runsConceded: 0 };
        if (isLegal) bos.legalBalls += 1;
        bos.runsConceded += runsConcededThisBall;
        bowlerOverStats.set(d.bowler, bos);

        // Wickets & fielding
        for (const w of d.wickets ?? []) {
          const outPlayer = ensurePlayer(w.player_out, batTeam, isSuperOver);
          outPlayer.played = true;
          const kind = (w.kind ?? "").toLowerCase();

          if (kind !== "retired hurt") {
            outPlayer.dismissed = true;
            outPlayer.dismissalKind = kind;
          }

          if (!NON_BOWLER_WICKETS.has(kind)) {
            bowler.wickets += 1;
          }

          if (kind === "caught and bowled") {
            bowler.catches += 1;
          } else if (kind === "caught") {
            for (const f of w.fielders ?? []) {
              if (f.name && !f.substitute) {
                const fielder = ensurePlayer(f.name, bowlTeam, isSuperOver);
                fielder.played = true;
                fielder.catches += 1;
              }
            }
          } else if (kind === "stumped") {
            for (const f of w.fielders ?? []) {
              if (f.name && !f.substitute) {
                const fielder = ensurePlayer(f.name, bowlTeam, isSuperOver);
                fielder.played = true;
                fielder.stumpings += 1;
              }
            }
          } else if (kind === "run out") {
            for (const f of w.fielders ?? []) {
              if (f.name && !f.substitute) {
                const fielder = ensurePlayer(f.name, bowlTeam, isSuperOver);
                fielder.played = true;
                fielder.runOuts += 1;
              }
            }
          }
        }
      }

      // Maiden over check (complete over of 6 legal balls, 0 runs conceded by bowler)
      if (!isSuperOver) {
        for (const [bName, bos] of bowlerOverStats.entries()) {
          if (bos.legalBalls === 6 && bos.runsConceded === 0) {
            const bowler = ensurePlayer(bName, bowlTeam, false);
            bowler.maidens += 1;
          }
        }
      }
    }
  }

  // Finalize ducks: dismissed having faced at least one ball with 0 runs
  const stats = Array.from(map.values()).map((entry) => {
    entry.duck = entry.dismissed && entry.runs === 0 && entry.balls >= 1;
    return {
      matchId,
      ...entry,
    };
  });

  return { match, stats };
}
