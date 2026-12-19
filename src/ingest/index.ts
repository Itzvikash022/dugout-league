import AdmZip from "adm-zip";
import { nanoid } from "nanoid";
import { bumpStatsVersion, cols, withTransaction } from "../lib/db";
import { normalizePlayerName } from "../lib/auctionMath";
import { clearStandingsCache } from "../lib/scoring";
import { logger } from "../lib/logger";
import { notifyLeague } from "../server/audit";
import { parseCricsheetMatch, type CricsheetMatchJson } from "./parser";
import type { IngestionRunDoc } from "../lib/types";

const LOCK_ID = "cricsheet_ingestion";
const LOCK_TTL_MS = 10 * 60 * 1000;
const CRICSHEET_URL = "https://cricsheet.org/downloads/ipl_male_json.zip";

export interface IngestionOptions {
  trigger: "cli" | "admin" | "cron";
  triggeredBy?: string;
  force?: boolean;
  history?: boolean;
  replay?: boolean;
  season?: string;
  until?: string;
  archivePath?: string;
  matchIds?: string[];
  onComplete?: (statsVersion: number, added: number, updated: number) => void;
}

async function acquireLock(owner: string): Promise<boolean> {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + LOCK_TTL_MS);
  try {
    await cols().locks.updateOne(
      { _id: LOCK_ID, $or: [{ expiresAt: { $lte: now } }, { owner }] },
      { $set: { owner, expiresAt } },
      { upsert: true }
    );
    const held = await cols().locks.findOne({ _id: LOCK_ID });
    return held?.owner === owner;
  } catch (err: unknown) {
    if ((err as { code?: number })?.code === 11000) return false;
    throw err;
  }
}

async function releaseLock(owner: string): Promise<void> {
  await cols().locks.deleteOne({ _id: LOCK_ID, owner }).catch(() => {});
}

export async function autoMapUnmappedPlayers(): Promise<number> {
  const c = cols();
  const unmapped = await c.players.find({ cricsheetId: null, active: true }).toArray();
  if (unmapped.length === 0) return 0;

  // Build unique registry lookup from playerMatchStats
  const agg = await c.playerMatchStats
    .aggregate<{ _id: string; name: string; team: string }>([
      { $group: { _id: "$cricsheetPlayerId", name: { $first: "$name" }, team: { $first: "$team" } } },
    ])
    .toArray();

  const byNormName = new Map<string, Array<{ id: string; team: string }>>();
  for (const row of agg) {
    const key = normalizePlayerName(row.name);
    const arr = byNormName.get(key) ?? [];
    arr.push({ id: row._id, team: row.team });
    byNormName.set(key, arr);
  }

  let mapped = 0;
  for (const player of unmapped) {
    const norm = normalizePlayerName(player.name);
    const candidates = byNormName.get(norm);
    if (candidates && candidates.length === 1) {
      await c.players.updateOne(
        { _id: player._id },
        { $set: { cricsheetId: candidates[0].id, mappingStatus: "mapped" } }
      );
      mapped += 1;
    } else if (candidates && candidates.length > 1) {
      const teamMatch = candidates.filter((cand) => cand.team === player.franchise);
      if (teamMatch.length === 1) {
        await c.players.updateOne(
          { _id: player._id },
          { $set: { cricsheetId: teamMatch[0].id, mappingStatus: "mapped" } }
        );
        mapped += 1;
      } else {
        await c.players.updateOne({ _id: player._id }, { $set: { mappingStatus: "needs_review" } });
      }
    }
  }
  return mapped;
}

export async function runIngestion(opts: IngestionOptions): Promise<IngestionRunDoc> {
  const c = cols();
  const runId = nanoid(12);
  const startedAt = new Date();
  const runDoc: IngestionRunDoc = {
    _id: runId,
    trigger: opts.trigger,
    triggeredBy: opts.triggeredBy,
    startedAt,
    finishedAt: null,
    status: "running",
    added: 0,
    updated: 0,
    skipped: 0,
    errors: [],
  };

  const gotLock = await acquireLock(runId);
  if (!gotLock) {
    const skippedRun: IngestionRunDoc = {
      ...runDoc,
      finishedAt: new Date(),
      status: "already_running",
      errors: ["Another ingestion run is currently in progress."],
    };
    await c.ingestionRuns.insertOne(skippedRun);
    return skippedRun;
  }

  await c.ingestionRuns.insertOne(runDoc);

  try {
    let zipBuffer: Buffer;
    if (opts.archivePath) {
      const fs = await import("fs");
      logger.info({ runId, archivePath: opts.archivePath }, "Reading local Cricsheet archive...");
      zipBuffer = fs.readFileSync(opts.archivePath);
    } else {
      logger.info({ runId, trigger: opts.trigger }, "Downloading Cricsheet IPL archive...");
      const resp = await fetch(CRICSHEET_URL);
      if (!resp.ok) {
        throw new Error(`Cricsheet download failed with HTTP ${resp.status}`);
      }
      zipBuffer = Buffer.from(await resp.arrayBuffer());
    }
    const zip = new AdmZip(zipBuffer);
    const entries = zip.getEntries().filter((e) => !e.isDirectory && /^\d+\.json$/.test(e.entryName));

    // By default limit to latest season (2025/2026) unless --history or --replay is passed
    const currentYear = String(new Date().getFullYear());
    const minYear = opts.history || opts.replay ? 2008 : Number(currentYear) - 1;

    // Pre-parse metadata when in replay mode so we can sort chronologically and cut off cleanly
    let orderedEntries: Array<{ entry: AdmZip.IZipEntry; matchId: string; rawJson: string; parsedJson: CricsheetMatchJson }> = [];
    if (opts.replay) {
      const targetSeason = opts.season ?? currentYear;
      const isDateCutoff = Boolean(opts.until && /^\d{4}-\d{2}-\d{2}$/.test(opts.until));
      const numCutoff = opts.until && !isDateCutoff ? Number(opts.until) : null;

      for (const entry of entries) {
        const matchId = entry.entryName.replace(/\.json$/, "");
        const rawJson = entry.getData().toString("utf8");
        const parsedJson = JSON.parse(rawJson) as CricsheetMatchJson;
        const season = String(parsedJson.info.season ?? "");
        if (season !== targetSeason) continue;
        orderedEntries.push({ entry, matchId, rawJson, parsedJson });
      }

      orderedEntries.sort((a, b) => {
        const da = a.parsedJson.info.dates?.[0] ?? "";
        const db = b.parsedJson.info.dates?.[0] ?? "";
        if (da !== db) return da.localeCompare(db);
        const ma = Number(a.parsedJson.info.event?.match_number ?? 9999);
        const mb = Number(b.parsedJson.info.event?.match_number ?? 9999);
        if (ma !== mb) return ma - mb;
        return a.matchId.localeCompare(b.matchId);
      });

      if (isDateCutoff && opts.until) {
        orderedEntries = orderedEntries.filter((x) => (x.parsedJson.info.dates?.[0] ?? "") <= opts.until!);
      } else if (numCutoff !== null && Number.isFinite(numCutoff)) {
        orderedEntries = orderedEntries.filter((x, idx) => {
          const mn = x.parsedJson.info.event?.match_number;
          if (mn !== undefined && Number.isFinite(Number(mn))) {
            return Number(mn) <= numCutoff;
          }
          return idx + 1 <= numCutoff;
        });
      }
      logger.info(
        { runId, season: targetSeason, until: opts.until ?? "end", matched: orderedEntries.length },
        "Replay mode filtered matches"
      );
    } else {
      orderedEntries = entries.map((entry) => ({
        entry,
        matchId: entry.entryName.replace(/\.json$/, ""),
        rawJson: "",
        parsedJson: null as unknown as CricsheetMatchJson,
      }));
    }

    let added = 0;
    let updated = 0;
    let skipped = 0;
    const errors: string[] = [];

    for (const item of orderedEntries) {
      const { entry, matchId } = item;
      if (opts.matchIds && opts.matchIds.length > 0 && !opts.matchIds.includes(matchId)) {
        continue;
      }

      try {
        const rawJson = item.rawJson || entry.getData().toString("utf8");
        const parsedJson = item.parsedJson || (JSON.parse(rawJson) as CricsheetMatchJson);
        const matchYear = Number((parsedJson.info.dates?.[0] ?? "0").slice(0, 4));
        if (!opts.history && !opts.replay && matchYear > 0 && matchYear < minYear) {
          skipped += 1;
          continue;
        }

        const parsed = parseCricsheetMatch(matchId, parsedJson, rawJson);
        const existing = await c.matches.findOne({ _id: matchId });

        if (existing && !opts.force && existing.sourceHash === parsed.match.sourceHash) {
          skipped += 1;
          continue;
        }

        await withTransaction(async (session) => {
          // Preserve any admin overrides before replacing stats
          const oldOverrides = await c.playerMatchStats
            .find({ matchId, overrides: { $ne: null } }, { session })
            .toArray();
          const overrideMap = new Map(
            oldOverrides.map((o) => [
              `${o.cricsheetPlayerId}::${Boolean(o.isSuperOver)}`,
              { overrides: o.overrides, overriddenBy: o.overriddenBy, overriddenAt: o.overriddenAt },
            ])
          );

          await c.matches.updateOne(
            { _id: matchId },
            {
              $set: {
                ...parsed.match,
                version: existing ? existing.version + 1 : 1,
                ingestedAt: new Date(),
              },
            },
            { upsert: true, session }
          );

          if (parsed.stats.length > 0) {
            const ops = parsed.stats.map((st) => {
              const saved = overrideMap.get(`${st.cricsheetPlayerId}::${st.isSuperOver}`);
              return {
                updateOne: {
                  filter: {
                    matchId: st.matchId,
                    cricsheetPlayerId: st.cricsheetPlayerId,
                    isSuperOver: st.isSuperOver,
                  },
                  update: {
                    $set: {
                      ...st,
                      overrides: saved?.overrides ?? null,
                      overriddenBy: saved?.overriddenBy ?? null,
                      overriddenAt: saved?.overriddenAt ?? null,
                    },
                    $setOnInsert: { _id: nanoid(12) },
                  },
                  upsert: true,
                },
              };
            });
            await c.playerMatchStats.bulkWrite(ops, { session });
          }
        });

        if (existing) updated += 1;
        else added += 1;
      } catch (err: unknown) {
        const msg = `Match ${matchId}: ${(err as Error).message}`;
        errors.push(msg);
        logger.warn({ err, matchId }, "Failed parsing match");
      }
    }

    await autoMapUnmappedPlayers();
    const newVersion = added > 0 || updated > 0 ? await bumpStatsVersion() : (await c.meta.findOne({ _id: "global" }))?.statsVersion ?? 0;

    if (added > 0 || updated > 0) {
      clearStandingsCache();
      const leagues = await c.leagues.find({ status: { $in: ["SEASON", "AUCTION_CLOSED"] } }).toArray();
      for (const league of leagues) {
        await notifyLeague(league._id, {
          category: "season",
          title: updated > 0 && added === 0 ? "Match stats corrected" : "Leaderboard updated",
          body: `${added} new match(es), ${updated} updated from Cricsheet.`,
          link: `/leagues/${league._id}`,
        });
      }
      opts.onComplete?.(newVersion, added, updated);
    }

    const finished: IngestionRunDoc = {
      ...runDoc,
      finishedAt: new Date(),
      status: "success",
      added,
      updated,
      skipped,
      errors,
    };
    await c.ingestionRuns.updateOne({ _id: runId }, { $set: finished });
    return finished;
  } catch (err: unknown) {
    const finished: IngestionRunDoc = {
      ...runDoc,
      finishedAt: new Date(),
      status: "failed",
      errors: [(err as Error).message],
    };
    await c.ingestionRuns.updateOne({ _id: runId }, { $set: finished });
    return finished;
  } finally {
    await releaseLock(runId);
  }
}
