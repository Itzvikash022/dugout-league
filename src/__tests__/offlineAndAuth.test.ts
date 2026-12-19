import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { connectDb, closeDb, cols } from "../lib/db";
import { ensureIndexes } from "../lib/indexes";
import { isMatchDataEnabled, isPushEnabled, isOAuthEnabled, isSmtpEnabled, getSeasonStatus } from "../lib/flags";
import { createUserByIdentifier, findUserByIdentifier, deleteAllUserSessions, createSession, getUserFromToken } from "../server/auth";
import { parseAndVerifySquads } from "../scripts/seedSquads";

describe("Offline Mode, Feature Flags, Continue Auth & Squad Parser", () => {
  let repl: MongoMemoryReplSet;

  beforeAll(async () => {
    repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    const db = await connectDb(repl.getUri("offline_test"));
    await ensureIndexes(db);
  });

  afterAll(async () => {
    await closeDb();
    await repl.stop();
  });

  it("defaults all external integrations to disabled (offline mode)", () => {
    delete process.env.MATCH_DATA_ENABLED;
    delete process.env.PUSH_ENABLED;
    delete process.env.OAUTH_ENABLED;
    delete process.env.SMTP_ENABLED;
    expect(isMatchDataEnabled()).toBe(false);
    expect(isPushEnabled()).toBe(false);
    expect(isOAuthEnabled()).toBe(false);
    expect(isSmtpEnabled()).toBe(false);
    const status = getSeasonStatus();
    expect(status.dataStatus).toBe("PENDING");
    expect(status.seasonStartDate).toBe("2027-03-27");
  });

  it("supports Continue auth: create by identifier, lookup case-insensitively, logout everywhere", async () => {
    const created = await createUserByIdentifier("  Rohit.Test@Example.com ", "Rohit Sharma");
    expect(created.identifier).toBe("rohit.test@example.com");
    expect(created.name).toBe("Rohit Sharma");

    const found = await findUserByIdentifier("ROHIT.TEST@EXAMPLE.COM");
    expect(found?._id).toBe(created._id);

    const s1 = await createSession(created._id);
    const s2 = await createSession(created._id);
    expect((await getUserFromToken(s1.token))?._id).toBe(created._id);
    expect((await getUserFromToken(s2.token))?._id).toBe(created._id);

    const deleted = await deleteAllUserSessions(created._id);
    expect(deleted).toBe(2);
    expect(await getUserFromToken(s1.token)).toBeNull();
    expect(await getUserFromToken(s2.token)).toBeNull();
  });

  it("keeps existing username/email users working with Continue flow", async () => {
    const now = new Date();
    await cols().users.insertOne({
      _id: "legacy-u1",
      email: "legacy@dugout.local",
      username: "legacyfan",
      name: "Legacy Fan",
      createdAt: now,
      updatedAt: now,
    });
    expect((await findUserByIdentifier("LEGACYFAN"))?._id).toBe("legacy-u1");
    expect((await findUserByIdentifier("legacy@dugout.local"))?._id).toBe("legacy-u1");
  });

  it("rejects malformed squad CSV in seed:squads verifier", () => {
    const badMd = "```csv\nname,franchise,role,nationality,iplStatus,iplPriceCr\nPlayer One,MI,Coach,India,Retained,10\n```";
    const { report } = parseAndVerifySquads(badMd);
    expect(report.errors.length).toBeGreaterThan(0);
    expect(report.errors.some((e) => e.includes("invalid role"))).toBe(true);
    expect(report.errors.some((e) => e.includes("Total count mismatch"))).toBe(true);
  });

  it("makes no outbound network requests during offline startup & auth operations", async () => {
    const originalFetch = globalThis.fetch;
    const blockedCalls: string[] = [];
    globalThis.fetch = ((url: string | URL | Request) => {
      const target = typeof url === "string" ? url : url instanceof URL ? url.toString() : url.url;
      blockedCalls.push(target);
      return Promise.reject(new Error(`Unexpected outbound request: ${target}`));
    }) as typeof fetch;

    try {
      await findUserByIdentifier("legacyfan");
      getSeasonStatus();
      expect(blockedCalls).toEqual([]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
