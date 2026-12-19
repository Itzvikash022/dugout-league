import "dotenv/config";
import fs from "fs";
import path from "path";
import { nanoid } from "nanoid";
import { parse as parseCsv } from "csv-parse/sync";
import { connectDb, closeDb, cols } from "../lib/db";
import { ensureIndexes } from "../lib/indexes";
import { normalizePlayerName, normalizeFranchise } from "../lib/auctionMath";
import { isOverseasPlayer } from "../lib/franchises";
import type { PlayerCatalogDoc, PlayerDoc, PlayerRole } from "../lib/types";

const EXPECTED_TOTAL = 249;
const EXPECTED_TEAM_COUNTS: Record<string, number> = {
  MI: 24,
  RCB: 25,
  CSK: 25,
  KKR: 25,
  SRH: 25,
  RR: 25,
  DC: 25,
  PBKS: 25,
  GT: 25,
  LSG: 25,
};
const EXPECTED_OVERSEAS: Record<string, number> = {
  RCB: 8,
  KKR: 8,
  PBKS: 7,
  CSK: 6,
  DC: 7,
  RR: 8,
  MI: 7,
  SRH: 8,
  LSG: 6,
  GT: 7,
};
const VALID_ROLES = new Set<PlayerRole>(["Batter", "Bowler", "All-rounder", "Wicketkeeper"]);

export function extractCsvFromMarkdown(mdText: string): string {
  const csvBlock = mdText.match(/```csv\s*([\s\S]*?)```/i);
  if (csvBlock && csvBlock[1]) return csvBlock[1].trim();
  const lines = mdText
    .split(/\r?\n/)
    .filter((l) => l.trim().startsWith("name,franchise,role") || /^[A-Za-z].*,[A-Z]{2,4},/.test(l.trim()));
  if (lines.length === 0) {
    throw new Error("Could not find a ```csv block or CSV rows in data/ipl_2027_squads.md");
  }
  return lines.join("\n");
}

export interface ParsedCatalogRow {
  name: string;
  normalizedName: string;
  franchise: string;
  role: PlayerRole;
  nationality: string;
  iplStatus: string;
  iplPriceCr: number;
}

export function parseAndVerifySquads(mdText: string): {
  rows: ParsedCatalogRow[];
  report: {
    total: number;
    byTeam: Record<string, number>;
    overseasByTeam: Record<string, number>;
    errors: string[];
  };
} {
  const csvText = extractCsvFromMarkdown(mdText);
  const raw = parseCsv(csvText, { columns: true, skip_empty_lines: true, trim: true }) as Array<Record<string, string>>;
  const errors: string[] = [];
  const rows: ParsedCatalogRow[] = [];
  const seenKey = new Set<string>();
  const byTeam: Record<string, number> = {};
  const overseasByTeam: Record<string, number> = {};

  for (const [idx, r] of raw.entries()) {
    const name = (r.name ?? "").trim();
    const franchise = normalizeFranchise((r.franchise ?? "").trim());
    const role = (r.role ?? "").trim() as PlayerRole;
    const nationality = (r.nationality ?? "India").trim();
    const iplStatus = (r.iplStatus ?? "Retained").trim();
    const iplPriceCr = Number(r.iplPriceCr ?? 0);

    if (!name) {
      errors.push(`Row ${idx + 1}: missing name`);
      continue;
    }
    if (!VALID_ROLES.has(role)) {
      errors.push(`Row ${idx + 1} (${name}): invalid role "${role}"`);
    }
    const normalizedName = normalizePlayerName(name);
    const key = `${franchise}:${normalizedName}`;
    if (seenKey.has(key)) {
      errors.push(`Duplicate player: ${name} (${franchise})`);
      continue;
    }
    seenKey.add(key);

    byTeam[franchise] = (byTeam[franchise] ?? 0) + 1;
    if (isOverseasPlayer(nationality)) {
      overseasByTeam[franchise] = (overseasByTeam[franchise] ?? 0) + 1;
    }

    rows.push({
      name,
      normalizedName,
      franchise,
      role,
      nationality,
      iplStatus,
      iplPriceCr: Number.isFinite(iplPriceCr) ? iplPriceCr : 0,
    });
  }

  if (rows.length !== EXPECTED_TOTAL) {
    errors.push(`Total count mismatch: got ${rows.length}, expected ${EXPECTED_TOTAL}`);
  }
  for (const [team, expected] of Object.entries(EXPECTED_TEAM_COUNTS)) {
    const got = byTeam[team] ?? 0;
    if (got !== expected) errors.push(`Team ${team} count mismatch: got ${got}, expected ${expected}`);
  }
  for (const [team, expected] of Object.entries(EXPECTED_OVERSEAS)) {
    const got = overseasByTeam[team] ?? 0;
    if (got !== expected) errors.push(`Team ${team} overseas mismatch: got ${got}, expected ${expected}`);
  }

  return { rows, report: { total: rows.length, byTeam, overseasByTeam, errors } };
}

export async function seedSquadsFromFile(filePath: string) {
  const mdText = fs.readFileSync(filePath, "utf8");
  const { rows, report } = parseAndVerifySquads(mdText);

  console.log("=== IPL 2027 Squad Verification Report ===");
  console.log(`Total players: ${report.total}`);
  console.log("Per team:", report.byTeam);
  console.log("Overseas:", report.overseasByTeam);

  if (report.errors.length > 0) {
    console.error("Verification FAILED:");
    for (const e of report.errors) console.error("  -", e);
    throw new Error(`Squad verification failed with ${report.errors.length} error(s).`);
  }

  const c = cols();
  const now = new Date();

  let upserted = 0;
  for (const r of rows) {
    const res = await c.playerCatalog.updateOne(
      { franchise: r.franchise, normalizedName: r.normalizedName },
      {
        $set: {
          name: r.name,
          role: r.role,
          nationality: r.nationality,
          iplStatus: r.iplStatus,
          iplPriceCr: r.iplPriceCr,
          cricsheetId: null,
          mappingStatus: "unmatched",
          updatedAt: now,
        },
        $setOnInsert: {
          _id: nanoid(12),
          franchise: r.franchise,
          normalizedName: r.normalizedName,
          version: 1,
        },
      },
      { upsert: true }
    );
    if (res.upsertedCount > 0 || res.modifiedCount > 0) upserted += 1;
  }

  // Replace pool for every league that has NOT started its auction
  const leagues = await c.leagues.find({}).toArray();
  const replacedLeagues: string[] = [];
  const skippedLeagues: string[] = [];

  for (const league of leagues) {
    if (league.status === "SETUP" || league.status === "LOBBY") {
      await c.players.deleteMany({ leagueId: league._id });
      const docs: PlayerDoc[] = rows.map((r) => ({
        _id: nanoid(12),
        leagueId: league._id,
        name: r.name,
        franchise: r.franchise,
        role: r.role,
        nationality: r.nationality,
        basePrice: league.settings.defaultBasePrice ?? 0.2,
        basePriceOverride: null,
        iplStatus: r.iplStatus,
        iplPriceCr: r.iplPriceCr,
        cricsheetId: null,
        mappingStatus: "unmatched",
        active: true,
        version: 1,
        createdAt: now,
        updatedAt: now,
      }));
      if (docs.length > 0) await c.players.insertMany(docs);
      replacedLeagues.push(`${league.name} (${league.code})`);
    } else {
      console.warn(`SKIPPED started league: ${league.name} (${league.code}, status=${league.status})`);
      skippedLeagues.push(`${league.name} (${league.code})`);
    }
  }

  console.log(`Catalog upserted/changed: ${upserted}`);
  console.log(`Replaced pools for unstarted leagues: ${replacedLeagues.join(", ") || "none"}`);
  return { report, upserted, replacedLeagues, skippedLeagues };
}

async function main() {
  const filePath = path.resolve(process.argv[2] ?? "data/ipl_2027_squads.md");
  if (!fs.existsSync(filePath)) {
    console.error(
      `Missing file: ${filePath}\n` +
        "Copy ipl_2027_squads.md into data/ipl_2027_squads.md and re-run: npm run seed:squads"
    );
    process.exit(1);
  }
  await connectDb();
  await ensureIndexes(await connectDb());
  try {
    await seedSquadsFromFile(filePath);
  } finally {
    await closeDb();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
