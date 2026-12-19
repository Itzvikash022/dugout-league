import "dotenv/config";
import fs from "fs";
import AdmZip from "adm-zip";
import { nanoid } from "nanoid";
import { connectDb, closeDb, cols } from "../lib/db";
import { ensureIndexes } from "../lib/indexes";
import { normalizeFranchise } from "../lib/auctionMath";
import { DEFAULT_LEAGUE_SETTINGS, DEFAULT_SCORING_RULES, type PlayerDoc } from "../lib/types";
import type { CricsheetMatchJson } from "../ingest/parser";
import { logger } from "../lib/logger";

const CRICSHEET_URL = "https://cricsheet.org/downloads/ipl_male_json.zip";

export async function extract2026SquadPlayers(archivePath?: string): Promise<
  Array<{ name: string; franchise: string; cricsheetId: string; role: PlayerDoc["role"] }>
> {
  let buf: Buffer;
  if (archivePath) {
    buf = fs.readFileSync(archivePath);
  } else {
    const resp = await fetch(CRICSHEET_URL);
    if (!resp.ok) throw new Error(`Download failed: HTTP ${resp.status}`);
    buf = Buffer.from(await resp.arrayBuffer());
  }
  const zip = new AdmZip(buf);
  const entries = zip.getEntries().filter((e) => !e.isDirectory && /^\d+\.json$/.test(e.entryName));

  const seen = new Map<string, { name: string; franchise: string; cricsheetId: string; role: PlayerDoc["role"] }>();
  const bowledIds = new Set<string>();
  const battedIds = new Set<string>();

  for (const e of entries) {
    const json = JSON.parse(e.getData().toString("utf8")) as CricsheetMatchJson;
    if (String(json.info.season ?? "") !== "2026") continue;
    const reg = json.info.registry?.people ?? {};

    for (const [teamRaw, names] of Object.entries(json.info.players ?? {})) {
      const franchise = normalizeFranchise(teamRaw);
      for (const name of names) {
        const cricsheetId = reg[name] ?? `name:${name.toLowerCase().trim()}`;
        if (!seen.has(cricsheetId)) {
          seen.set(cricsheetId, { name, franchise, cricsheetId, role: "Batter" });
        }
      }
    }

    for (const inn of json.innings ?? []) {
      for (const ov of inn.overs ?? []) {
        for (const d of ov.deliveries ?? []) {
          const bid = reg[d.batter];
          const wid = reg[d.bowler];
          if (bid) battedIds.add(bid);
          if (wid) bowledIds.add(wid);
        }
      }
    }
  }

  for (const [cid, p] of seen.entries()) {
    const didBat = battedIds.has(cid);
    const didBowl = bowledIds.has(cid);
    if (didBat && didBowl) p.role = "All-rounder";
    else if (didBowl) p.role = "Bowler";
    else p.role = "Batter";
  }

  return Array.from(seen.values()).sort((a, b) => a.franchise.localeCompare(b.franchise) || a.name.localeCompare(b.name));
}

export async function seedDryRunLeague2026(archivePath?: string, leagueCode = "DRY26") {
  const c = cols();
  const existing = await c.leagues.findOne({ code: leagueCode });
  if (existing) {
    logger.info({ leagueCode }, "Dry-run league already exists.");
    return { leagueId: existing._id, created: false };
  }

  const pool = await extract2026SquadPlayers(archivePath);
  const now = new Date();
  const defs = [
    { name: "DryRun 1", email: "dry1@test.local", teamName: "DryRun Royals", color: "#38BDF8" },
    { name: "DryRun 2", email: "dry2@test.local", teamName: "DryRun Kings", color: "#FF4D4D" },
    { name: "DryRun 3", email: "dry3@test.local", teamName: "DryRun Titans", color: "#FBBF24" },
  ];

  const userIds: string[] = [];
  for (const d of defs) {
    const uid = nanoid(10);
    await c.users.updateOne(
      { email: d.email },
      { $setOnInsert: { _id: uid, email: d.email, name: d.name, avatarColor: d.color, createdAt: now, updatedAt: now } },
      { upsert: true }
    );
    const u = await c.users.findOne({ email: d.email });
    userIds.push(u!._id);
  }

  const leagueId = nanoid(10);
  await c.leagues.insertOne({
    _id: leagueId,
    name: "IPL 2026 Dry-Run Replay",
    code: leagueCode,
    ownerId: userIds[0],
    status: "SEASON",
    settings: { ...DEFAULT_LEAGUE_SETTINGS, maxManagers: 6, minSquad: 1, maxSquad: 25 },
    rulesVersion: 1,
    paused: false,
    version: 1,
    createdAt: now,
    updatedAt: now,
  });

  await c.scoringRules.insertOne({
    _id: nanoid(12),
    leagueId,
    version: 1,
    rules: DEFAULT_SCORING_RULES,
    preset: "balanced",
    changedBy: userIds[0],
    note: "Initial dry-run rules",
    at: now,
  });

  const playerDocs: PlayerDoc[] = pool.map((p) => ({
    _id: nanoid(10),
    leagueId,
    name: p.name,
    franchise: p.franchise,
    role: p.role,
    basePrice: 1.0,
    cricsheetId: p.cricsheetId,
    mappingStatus: "mapped",
    active: true,
    createdAt: now,
  }));
  await c.players.insertMany(playerDocs);

  for (let i = 0; i < userIds.length; i++) {
    await c.memberships.insertOne({
      _id: nanoid(12),
      leagueId,
      userId: userIds[i],
      role: i === 0 ? "admin" : "manager",
      teamName: defs[i].teamName,
      teamColor: defs[i].color,
      budgetRemaining: 100,
      squadCount: 0,
      ready: true,
      main11PlayerIds: [],
      main11LockedAt: null,
      joinedAt: now,
    });
  }

  logger.info({ leagueId, leagueCode, poolCount: playerDocs.length }, "Dry-run 2026 league seeded.");
  return { leagueId, created: true, poolCount: playerDocs.length, userIds };
}

if (require.main === module) {
  const archiveArg = process.argv.find((a) => a.startsWith("--archive="))?.slice("--archive=".length) ?? process.env.CRICSHEET_ARCHIVE_PATH;
  connectDb()
    .then(async (db) => {
      await ensureIndexes(db);
      await seedDryRunLeague2026(archiveArg);
      await closeDb();
    })
    .catch((err) => {
      logger.error({ err }, "seed:dryrun failed");
      process.exit(1);
    });
}
