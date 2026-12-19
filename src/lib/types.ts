export type LeagueStatus =
  | "SETUP"
  | "LOBBY"
  | "ROUND1"
  | "UNSOLD_REVIEW"
  | "ROUND2"
  | "AUCTION_CLOSED"
  | "SEASON"
  | "COMPLETE";

export type MemberRole = "admin" | "manager" | "spectator";

export type PlayerRole = "Batter" | "Bowler" | "All-rounder" | "Wicketkeeper";

export type MappingStatus = "mapped" | "needs_review" | "unmatched";

export type LotStatus = "QUEUED" | "LIVE" | "SOLD" | "UNSOLD" | "SKIPPED";

export type VoteType = "skip" | "end";

export type Tiebreaker = "main11Points" | "wickets" | "runs";

export type RulePermissionMode = "admin" | "majority";

export type RulePreset = "balanced" | "batter" | "bowler" | "custom";

export interface BidLadderTier {
  upTo: number | null; // null = infinity
  increment: number;
}

export interface LeagueSettings {
  maxManagers: number;
  minSquad: number;
  maxSquad: number;
  budget: number;
  defaultBasePrice: number;
  bidLadder: BidLadderTier[];
  bidTimerSeconds: number;
  bidResetSeconds: number;
  interstitialSeconds: number;
  franchiseOrder: string[];
  playerOrder: "basePriceDesc" | "nameAsc" | "custom";
  skipVoteThreshold: "majority" | "unanimous";
  nominationLimit: number;
  rulePermissionMode: RulePermissionMode;
  ruleProposalExpiryHours: number;
  freezeRulesAtSeasonStart: boolean;
  tiebreaker: Tiebreaker;
  allowJumpBids: boolean;
  hideMain11UntilLock: boolean;
  requireWkInMain11: boolean;
  minBowlersInMain11: number;
  includeSuperOvers: boolean;
  countSuperOverWinner: boolean;
  undoWindowSeconds: number;
}

export const DEFAULT_FRANCHISE_ORDER = [
  "MI",
  "RCB",
  "CSK",
  "KKR",
  "SRH",
  "RR",
  "DC",
  "PBKS",
  "GT",
  "LSG",
];

export const DEFAULT_LEAGUE_SETTINGS: LeagueSettings = {
  maxManagers: 6,
  minSquad: 15,
  maxSquad: 25,
  budget: 100,
  defaultBasePrice: 0.2,
  bidLadder: [
    { upTo: 2, increment: 0.1 },
    { upTo: 5, increment: 0.25 },
    { upTo: null, increment: 0.5 },
  ],
  bidTimerSeconds: 20,
  bidResetSeconds: 10,
  interstitialSeconds: 3,
  franchiseOrder: DEFAULT_FRANCHISE_ORDER,
  playerOrder: "basePriceDesc",
  skipVoteThreshold: "majority",
  nominationLimit: 10,
  rulePermissionMode: "admin",
  ruleProposalExpiryHours: 24,
  freezeRulesAtSeasonStart: false,
  tiebreaker: "main11Points",
  allowJumpBids: false,
  hideMain11UntilLock: true,
  requireWkInMain11: false,
  minBowlersInMain11: 0,
  includeSuperOvers: false,
  countSuperOverWinner: true,
  undoWindowSeconds: 10,
};

export type RuleKey =
  | "run"
  | "four"
  | "six"
  | "milestone25"
  | "milestone50"
  | "milestone75"
  | "milestone100"
  | "duck"
  | "dismissed"
  | "wicket"
  | "haul3"
  | "haul4"
  | "haul5"
  | "maiden"
  | "dotBall"
  | "wide"
  | "noBall"
  | "catch"
  | "stumping"
  | "runOut"
  | "playingXI"
  | "teamWin"
  | "strikeRateBand"
  | "economyBand";

export interface ScoringRuleEntry {
  value: number;
  enabled: boolean;
  label: string;
  category: "batting" | "bowling" | "fielding" | "general";
}

export type ScoringRulesMap = Record<RuleKey, ScoringRuleEntry>;

export const DEFAULT_SCORING_RULES: ScoringRulesMap = {
  run: { value: 1, enabled: true, label: "Per run", category: "batting" },
  four: { value: 1, enabled: true, label: "Four bonus", category: "batting" },
  six: { value: 2, enabled: true, label: "Six bonus", category: "batting" },
  milestone25: { value: 2, enabled: true, label: "25+ runs milestone", category: "batting" },
  milestone50: { value: 8, enabled: true, label: "50+ runs milestone", category: "batting" },
  milestone75: { value: 12, enabled: true, label: "75+ runs milestone", category: "batting" },
  milestone100: { value: 16, enabled: true, label: "100+ runs milestone", category: "batting" },
  duck: { value: -2, enabled: true, label: "Duck (dismissed for 0)", category: "batting" },
  dismissed: { value: -1, enabled: true, label: "Dismissed", category: "batting" },
  strikeRateBand: { value: 2, enabled: false, label: "SR band bonus/penalty (min 10 balls)", category: "batting" },
  wicket: { value: 25, enabled: true, label: "Wicket", category: "bowling" },
  haul3: { value: 4, enabled: true, label: "3-wicket haul bonus", category: "bowling" },
  haul4: { value: 8, enabled: true, label: "4-wicket haul bonus", category: "bowling" },
  haul5: { value: 16, enabled: true, label: "5-wicket haul bonus", category: "bowling" },
  maiden: { value: 12, enabled: true, label: "Maiden over", category: "bowling" },
  dotBall: { value: 1, enabled: true, label: "Dot ball", category: "bowling" },
  wide: { value: -1, enabled: true, label: "Wide", category: "bowling" },
  noBall: { value: -2, enabled: true, label: "No-ball", category: "bowling" },
  economyBand: { value: 2, enabled: false, label: "Economy band bonus/penalty (min 2 overs)", category: "bowling" },
  catch: { value: 8, enabled: true, label: "Catch", category: "fielding" },
  stumping: { value: 12, enabled: true, label: "Stumping", category: "fielding" },
  runOut: { value: 8, enabled: true, label: "Run out", category: "fielding" },
  playingXI: { value: 4, enabled: true, label: "Playing XI (incl. Impact Player)", category: "general" },
  teamWin: { value: 4, enabled: true, label: "Team won bonus", category: "general" },
};

export interface UserDoc {
  _id: string;
  email: string;
  username?: string;
  identifier?: string;
  pinHash?: string;
  name: string;
  avatarEmoji?: string;
  avatarColor?: string;
  googleId?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface SessionDoc {
  _id: string;
  tokenHash: string;
  userId: string;
  expiresAt: Date;
  createdAt: Date;
}

export interface VerificationTokenDoc {
  _id: string;
  identifier: string; // email
  tokenHash: string;
  expiresAt: Date;
  createdAt: Date;
}

export interface LeagueDoc {
  _id: string;
  name: string;
  code: string;
  ownerId: string;
  status: LeagueStatus;
  settings: LeagueSettings;
  rulesVersion: number;
  paused: boolean;
  pausedAt?: Date | null;
  lastHeartbeatAt?: Date | null;
  lastSoldLotId?: string | null;
  lastSoldAt?: Date | null;
  round2DoneUserIds?: string[];
  endVoteOpen?: boolean;
  endVoteOpenedBy?: string | null;
  endVoteSubjectId?: string | null;
  recoveryWarning?: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface MembershipDoc {
  _id: string;
  leagueId: string;
  userId: string;
  role: MemberRole;
  teamName: string;
  teamColor: string;
  budgetRemaining: number;
  squadCount: number;
  ready: boolean;
  main11PlayerIds: string[];
  main11LockedAt: Date | null;
  joinedAt: Date;
}

export interface PlayerDoc {
  _id: string;
  leagueId: string;
  name: string;
  franchise: string;
  role: PlayerRole;
  nationality?: string;
  basePrice: number;
  basePriceOverride?: number | null;
  iplStatus?: string;
  iplPriceCr?: number | null;
  cricsheetId: string | null;
  mappingStatus: MappingStatus;
  active: boolean;
  version?: number;
  createdAt: Date;
  updatedAt?: Date;
}

export interface PlayerCatalogDoc {
  _id: string;
  normalizedName: string;
  name: string;
  franchise: string;
  role: PlayerRole;
  nationality: string;
  iplStatus: string;
  iplPriceCr: number;
  cricsheetId: string | null;
  mappingStatus: MappingStatus;
  version: number;
  updatedAt: Date;
}

export interface LotDoc {
  _id: string;
  leagueId: string;
  playerId: string;
  round: 1 | 2;
  order: number;
  status: LotStatus;
  currentBid: number;
  currentBidderId: string | null;
  bidCount: number;
  endsAt: Date | null;
  finalPrice: number | null;
  winnerId: string | null;
  version: number;
  updatedAt: Date;
}

export interface BidDoc {
  _id: string;
  leagueId: string;
  lotId: string;
  userId: string;
  amount: number;
  at: Date;
  clientBidId: string;
}

export interface VoteDoc {
  _id: string;
  leagueId: string;
  type: VoteType;
  subjectId: string;
  userId: string;
  choice: "yes" | "no";
  at: Date;
}

export interface NominationDoc {
  _id: string;
  leagueId: string;
  playerId: string;
  nominatedBy: string;
  at: Date;
}

export interface SquadPlayerDoc {
  _id: string;
  leagueId: string;
  userId: string;
  playerId: string;
  price: number;
  round: 1 | 2;
  acquiredAt: Date;
}

export interface MatchDoc {
  _id: string; // cricsheet match id
  season: string;
  date: string; // YYYY-MM-DD
  venue: string;
  teams: [string, string];
  matchNumber?: string;
  stage?: string;
  outcome: {
    winner?: string;
    result?: string; // "no result" | "tie" | etc.
    eliminator?: string;
    by?: { runs?: number; wickets?: number };
  };
  sourceHash: string;
  version: number;
  ingestedAt: Date;
}

export interface PlayerMatchStatsBase {
  played: boolean;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  dismissed: boolean;
  dismissalKind?: string;
  duck: boolean;
  wickets: number;
  legalBalls: number;
  runsConceded: number;
  maidens: number;
  dots: number;
  wides: number;
  noBalls: number;
  catches: number;
  stumpings: number;
  runOuts: number;
  teamWon?: boolean;
}

export interface PlayerMatchStatsDoc extends PlayerMatchStatsBase {
  _id: string;
  matchId: string;
  cricsheetPlayerId: string;
  name: string;
  team: string;
  isSuperOver?: boolean;
  overrides?: Partial<PlayerMatchStatsBase> | null;
  overriddenBy?: string | null;
  overriddenAt?: Date | null;
}

export type RuleProposalStatus = "OPEN" | "PASSED" | "REJECTED" | "EXPIRED" | "WITHDRAWN";

export interface RuleProposalDoc {
  _id: string;
  leagueId: string;
  proposedBy: string;
  proposedByName: string;
  rules: ScoringRulesMap;
  preset?: RulePreset;
  note?: string;
  status: RuleProposalStatus;
  votes: Record<string, "yes" | "no">;
  managerCount: number;
  createdAt: Date;
  expiresAt: Date;
  resolvedAt: Date | null;
}

export interface ScoringRulesDoc {
  _id: string;
  leagueId: string;
  version: number;
  rules: ScoringRulesMap;
  preset?: RulePreset;
  changedBy: string;
  note?: string;
  at: Date;
}

export interface NotificationDoc {
  _id: string;
  leagueId?: string;
  userId: string;
  category: "auction" | "season" | "rules" | "system";
  title: string;
  body: string;
  link?: string;
  read: boolean;
  at: Date;
}

export interface PushSubscriptionDoc {
  _id: string;
  userId: string;
  endpoint: string;
  keys: { p256dh: string; auth: string };
  createdAt: Date;
}

export interface AuditLogDoc {
  _id: string;
  leagueId: string;
  actorId: string;
  action: string;
  targetType?: string;
  targetId?: string;
  details?: Record<string, unknown>;
  at: Date;
}

export interface IngestionRunDoc {
  _id: string;
  trigger: "cli" | "admin" | "cron";
  triggeredBy?: string;
  startedAt: Date;
  finishedAt: Date | null;
  status: "running" | "success" | "failed" | "already_running";
  added: number;
  updated: number;
  skipped: number;
  errors: string[];
}

export interface LockDoc {
  _id: string;
  owner: string;
  expiresAt: Date;
}

export interface MetaDoc {
  _id: string;
  statsVersion: number;
  lastIngestedAt?: Date | null;
  updatedAt: Date;
}

export interface CommentDoc {
  _id: string;
  leagueId: string;
  matchId: string;
  userId: string;
  userName: string;
  text: string;
  at: Date;
}

export interface NotificationPrefsDoc {
  _id: string; // userId
  auction: boolean;
  season: boolean;
  rules: boolean;
  system: boolean;
  dailyDigestTime: string; // HH:MM
}

export type BidAckCode =
  | "OK"
  | "NOT_ELIGIBLE"
  | "OUTBID"
  | "BUDGET"
  | "TOO_LATE"
  | "INVALID_AMOUNT"
  | "PAUSED"
  | "DUPLICATE"
  | "NOT_LIVE"
  | "ERROR";

export interface ActionAck<T = unknown> {
  ok: boolean;
  code: BidAckCode | string;
  message: string;
  data?: T;
}

export interface AuctionSnapshot {
  serverNow: string;
  league: {
    _id: string;
    name: string;
    code: string;
    status: LeagueStatus;
    paused: boolean;
    version: number;
    endVoteOpen: boolean;
    endVoteSubjectId: string | null;
    lastSoldLotId: string | null;
    lastSoldAt: string | null;
    settings: LeagueSettings;
  };
  currentLot: (LotDoc & { player: PlayerDoc | null }) | null;
  recentBids: (BidDoc & { teamName?: string })[];
  skipVote: {
    active: boolean;
    yesCount: number;
    noCount: number;
    needed: number;
    userChoice: "yes" | "no" | null;
  };
  endVote: {
    active: boolean;
    yesCount: number;
    noCount: number;
    needed: number;
    userChoice: "yes" | "no" | null;
  };
  members: Array<{
    userId: string;
    name: string;
    teamName: string;
    teamColor: string;
    role: MemberRole;
    budgetRemaining: number;
    squadCount: number;
    ready: boolean;
    isSpectator: boolean;
  }>;
  progress: {
    franchise: string | null;
    franchiseIndex: number;
    totalFranchises: number;
    completedInRound: number;
    totalInRound: number;
    remainingInRound: number;
  };
  upcomingLots: Array<{
    _id: string;
    order: number;
    player: PlayerDoc | null;
  }>;
  recentActivity: Array<{
    _id: string;
    status: LotStatus;
    playerName: string;
    franchise: string;
    winnerTeam?: string;
    finalPrice: number | null;
    round: 1 | 2;
    updatedAt: string;
  }>;
  recoveryWarning?: string | null;
}

export interface AuctionBidDelta {
  type: "bid";
  leagueId: string;
  lotId: string;
  amount: number;
  bidderId: string;
  bidderTeamName: string;
  bidCount: number;
  endsAt: string;
  version: number;
  lotVersion: number;
  clientBidId: string;
  serverNow: string;
}

export interface AuctionSoldDelta {
  type: "sold" | "unsold";
  leagueId: string;
  lotId: string;
  status: "SOLD" | "UNSOLD" | "SKIPPED";
  playerId: string;
  playerName: string;
  franchise: string;
  round: 1 | 2;
  winnerId: string | null;
  winnerTeam?: string;
  finalPrice: number | null;
  budgetUpdates: Array<{
    userId: string;
    budgetRemaining: number;
    squadCount: number;
    isSpectator: boolean;
  }>;
  completedInRound: number;
  remainingInRound: number;
  version: number;
  lastSoldLotId: string | null;
  lastSoldAt: string | null;
  serverNow: string;
}
