import { z } from "zod";
import { DEFAULT_FRANCHISE_ORDER } from "./types";

export const magicLinkSchema = z.object({
  email: z.string().trim().email().max(254),
  name: z.string().trim().min(1).max(60).optional(),
});

const usernameField = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, "Username must be at least 3 characters.")
  .max(24, "Username must be 24 characters or fewer.")
  .regex(/^[a-z0-9][a-z0-9_.-]*$/, "Use only letters, numbers, dots, hyphens, or underscores.");

const pinField = z
  .string()
  .trim()
  .regex(/^\d{4,6}$/, "PIN must be 4 to 6 digits.");

export const checkUsernameSchema = z.object({
  username: usernameField,
});

export const pinRegisterSchema = z
  .object({
    name: z.string().trim().min(1, "Display name is required.").max(40, "Display name too long."),
    username: usernameField,
    pin: pinField,
    confirmPin: pinField,
  })
  .refine((data) => data.pin === data.confirmPin, {
    message: "PIN codes do not match.",
    path: ["confirmPin"],
  });

export const pinLoginSchema = z.object({
  username: usernameField,
  pin: pinField,
});

export const updateProfileSchema = z.object({
  name: z.string().trim().min(1).max(60),
  avatarEmoji: z.string().trim().max(8).optional(),
  avatarColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
});

export const bidLadderTierSchema = z.object({
  upTo: z.number().positive().nullable(),
  increment: z.number().positive().max(10),
});

export const leagueSettingsSchema = z.object({
  maxManagers: z.number().int().min(2).max(12).default(6),
  minSquad: z.number().int().min(11).max(25).default(15),
  maxSquad: z.number().int().min(11).max(30).default(25),
  budget: z.number().positive().max(500).default(100),
  defaultBasePrice: z.number().positive().max(10).default(0.2),
  bidLadder: z.array(bidLadderTierSchema).min(1).max(10).optional(),
  bidTimerSeconds: z.number().int().min(5).max(120).default(20),
  bidResetSeconds: z.number().int().min(3).max(60).default(10),
  interstitialSeconds: z.number().int().min(1).max(15).default(3),
  franchiseOrder: z.array(z.string().min(2).max(6)).min(1).max(12).default(DEFAULT_FRANCHISE_ORDER),
  playerOrder: z.enum(["basePriceDesc", "nameAsc", "custom"]).default("basePriceDesc"),
  skipVoteThreshold: z.enum(["majority", "unanimous"]).default("majority"),
  nominationLimit: z.number().int().min(1).max(30).default(10),
  rulePermissionMode: z.enum(["admin", "majority"]).default("admin"),
  ruleProposalExpiryHours: z.number().int().min(1).max(168).default(24),
  freezeRulesAtSeasonStart: z.boolean().default(false),
  tiebreaker: z.enum(["main11Points", "wickets", "runs"]).default("main11Points"),
  allowJumpBids: z.boolean().default(false),
  hideMain11UntilLock: z.boolean().default(true),
  requireWkInMain11: z.boolean().default(false),
  minBowlersInMain11: z.number().int().min(0).max(8).default(0),
  includeSuperOvers: z.boolean().default(false),
  countSuperOverWinner: z.boolean().default(true),
  undoWindowSeconds: z.number().int().min(3).max(60).default(10),
});

export const createLeagueSchema = z.object({
  name: z.string().trim().min(2).max(60),
  teamName: z.string().trim().min(2).max(40).optional(),
  teamColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  settings: leagueSettingsSchema.partial().optional(),
});

export const joinLeagueSchema = z.object({
  code: z.string().trim().min(4).max(12).transform((v) => v.toUpperCase()),
  teamName: z.string().trim().min(2).max(40).optional(),
  teamColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
});

export const playerInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  franchise: z.string().trim().min(2).max(10).transform((v) => v.toUpperCase()),
  role: z.enum(["Batter", "Bowler", "All-rounder", "Wicketkeeper"]),
  nationality: z.string().trim().max(40).optional(),
  basePrice: z.number().positive().max(25).optional(),
  cricsheetId: z.string().trim().max(64).nullable().optional(),
});

export const placeBidSchema = z.object({
  lotId: z.string().min(1),
  amount: z.number().positive().max(500),
  clientBidId: z.string().min(4).max(80),
  expectedCurrent: z.number().min(0).optional(),
});

export const castVoteSchema = z.object({
  subjectId: z.string().min(1),
  choice: z.enum(["yes", "no"]),
});

export const nominateSchema = z.object({
  playerId: z.string().min(1),
});

export const main11Schema = z.object({
  playerIds: z.array(z.string().min(1)).max(11),
});

export const scoringRuleEntrySchema = z.object({
  value: z.number().min(-100).max(200),
  enabled: z.boolean(),
  label: z.string().min(1).max(80),
  category: z.enum(["batting", "bowling", "fielding", "general"]),
});

export const updateRulesSchema = z.object({
  rules: z.record(z.string(), scoringRuleEntrySchema),
  preset: z.enum(["balanced", "batter", "bowler", "custom"]).optional(),
  note: z.string().trim().max(200).optional(),
});

export const statOverrideSchema = z.object({
  matchId: z.string().min(1),
  cricsheetPlayerId: z.string().min(1),
  patch: z.object({
    played: z.boolean().optional(),
    runs: z.number().int().min(0).max(400).optional(),
    balls: z.number().int().min(0).max(200).optional(),
    fours: z.number().int().min(0).max(60).optional(),
    sixes: z.number().int().min(0).max(40).optional(),
    dismissed: z.boolean().optional(),
    duck: z.boolean().optional(),
    wickets: z.number().int().min(0).max(10).optional(),
    legalBalls: z.number().int().min(0).max(60).optional(),
    runsConceded: z.number().int().min(0).max(150).optional(),
    maidens: z.number().int().min(0).max(10).optional(),
    dots: z.number().int().min(0).max(60).optional(),
    wides: z.number().int().min(0).max(30).optional(),
    noBalls: z.number().int().min(0).max(30).optional(),
    catches: z.number().int().min(0).max(10).optional(),
    stumpings: z.number().int().min(0).max(10).optional(),
    runOuts: z.number().int().min(0).max(10).optional(),
    teamWon: z.boolean().optional(),
  }),
  reason: z.string().trim().min(2).max(200).optional(),
});

export const ruleVoteSchema = z.object({
  choice: z.enum(["yes", "no"]),
});

export const commentSchema = z.object({
  text: z.string().trim().min(1).max(300),
});

export function sanitizeText(input: string): string {
  return input
    .replace(/[<>]/g, "")
    .replace(/[\u0000-\u001F\u007F]/g, "")
    .trim();
}
