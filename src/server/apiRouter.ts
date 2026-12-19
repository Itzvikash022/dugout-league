import { Router } from "express";
import { nanoid } from "nanoid";
import { parse as parseCsv } from "csv-parse/sync";
import { cols } from "../lib/db";
import { normalizeFranchise, normalizePlayerName } from "../lib/auctionMath";
import { clearStandingsCache, computeLeagueStandings, getPresetRules } from "../lib/scoring";
import {
  castVoteSchema,
  checkUsernameSchema,
  commentSchema,
  createLeagueSchema,
  joinLeagueSchema,
  leagueSettingsSchema,
  magicLinkSchema,
  main11Schema,
  nominateSchema,
  pinLoginSchema,
  pinRegisterSchema,
  placeBidSchema,
  playerInputSchema,
  ruleVoteSchema,
  sanitizeText,
  statOverrideSchema,
  updateProfileSchema,
  updateRulesSchema,
} from "../lib/validation";
import {
  DEFAULT_LEAGUE_SETTINGS,
  DEFAULT_SCORING_RULES,
  type LeagueDoc,
  type MembershipDoc,
  type PlayerDoc,
} from "../lib/types";
import {
  type AuthedRequest,
  authenticateUserWithPin,
  checkRateLimit,
  clearSessionCookie,
  consumeMagicLink,
  createOrGetUserByEmail,
  createSession,
  createUserByIdentifier,
  createUserWithPin,
  deleteAllUserSessions,
  deleteSession,
  findUserByIdentifier,
  hashPin,
  invalidateUserCache,
  isSuperAdmin,
  issueMagicLink,
  normalizeIdentifier,
  normalizeUsername,
  requireAdmin,
  requireMember,
  requireSession,
  requireSuperAdmin,
  SESSION_COOKIE_NAME,
  setSessionCookie,
  verifyPin,
} from "./auth";
import { getSeasonStatus, isMatchDataEnabled, isOAuthEnabled, isPushEnabled, isSmtpEnabled } from "../lib/flags";
import { logAudit, notifyLeague } from "./audit";
import { auctionService } from "./auctionService";
import { getPerfSnapshot } from "./perf";
import { getCurrentRules, getLeagueStandings, precomputeActiveLeaguesStandings, precomputeLeagueStandings } from "./standingsService";
import {
  castRuleVote,
  createRuleProposal,
  expireStaleProposals,
  withdrawRuleProposal,
} from "./ruleProposalService";
import { prefillLeaguePlayersFromCricsheet } from "../lib/prefillPlayers";

const TEAM_COLORS = ["#FF4D4D", "#38BDF8", "#FBBF24", "#22C55E", "#A78BFA", "#FB7185", "#2DD4BF", "#F97316"];

function generateCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

export function createApiRouter(emitToLeague: (leagueId: string, event: string, payload: unknown) => void): Router {
  const router = Router();

  // Public app config / feature flags (no secrets, zero external calls)
  router.get("/config", (_req, res) => {
    res.json({
      ok: true,
      matchDataEnabled: isMatchDataEnabled(),
      pushEnabled: isPushEnabled(),
      oauthEnabled: isOAuthEnabled(),
      smtpEnabled: isSmtpEnabled(),
      season: getSeasonStatus(),
    });
  });

  // --- UNIFIED CONTINUE LOGIN FLOW (no password, no email, no OAuth) ---
  router.post("/auth/continue", async (req, res) => {
    const ip = req.ip || req.socket.remoteAddress || "unknown";
    if (!checkRateLimit(`continue:ip:${ip}`, 30, 60_000)) {
      res.status(429).json({ ok: false, message: "Too many login attempts. Wait a minute and try again." });
      return;
    }

    const identifier = normalizeIdentifier(String(req.body?.identifier ?? ""));
    if (!identifier || identifier.length < 2 || identifier.length > 80) {
      res.status(400).json({ ok: false, message: "Enter an email or username (at least 2 characters)." });
      return;
    }
    if (!checkRateLimit(`continue:id:${identifier}`, 15, 60_000)) {
      res.status(429).json({ ok: false, message: "Too many attempts for this account. Wait a minute and try again." });
      return;
    }

    const existing = await findUserByIdentifier(identifier);
    if (existing) {
      if (existing.pinHash) {
        const pin = typeof req.body?.pin === "string" ? req.body.pin.trim() : "";
        if (!pin) {
          res.json({ ok: true, step: "pin", name: existing.name });
          return;
        }
        if (!verifyPin(pin, existing.pinHash)) {
          res.status(401).json({ ok: false, step: "pin", message: "Incorrect PIN. Try again." });
          return;
        }
      }
      const { token, expiresAt } = await createSession(existing._id);
      setSessionCookie(res, token, expiresAt);
      res.json({
        ok: true,
        step: "done",
        user: { _id: existing._id, name: existing.name, identifier: existing.identifier ?? existing.username ?? existing.email },
      });
      return;
    }

    const displayName = typeof req.body?.displayName === "string" ? sanitizeText(req.body.displayName).trim() : "";
    if (!displayName) {
      res.json({ ok: true, step: "register" });
      return;
    }
    if (displayName.length < 2 || displayName.length > 24) {
      res.status(400).json({ ok: false, step: "register", message: "Display name must be 2 to 24 characters." });
      return;
    }

    const user = await createUserByIdentifier(identifier, displayName);
    const { token, expiresAt } = await createSession(user._id);
    setSessionCookie(res, token, expiresAt);
    res.status(201).json({
      ok: true,
      step: "done",
      user: { _id: user._id, name: user.name, identifier: user.identifier },
    });
  });

  router.post("/auth/logout-all", requireSession, async (req: AuthedRequest, res) => {
    await deleteAllUserSessions(req.user!._id);
    clearSessionCookie(res);
    res.json({ ok: true, message: "Signed out of all devices." });
  });

  router.post("/auth/pin", requireSession, async (req: AuthedRequest, res) => {
    const pin = typeof req.body?.pin === "string" ? req.body.pin.trim() : "";
    if (pin === "") {
      await cols().users.updateOne({ _id: req.user!._id }, { $unset: { pinHash: "" }, $set: { updatedAt: new Date() } });
      invalidateUserCache(req.user!._id);
      res.json({ ok: true, message: "PIN removed." });
      return;
    }
    if (!/^\d{4,6}$/.test(pin)) {
      res.status(400).json({ ok: false, message: "PIN must be 4 to 6 digits." });
      return;
    }
    await cols().users.updateOne({ _id: req.user!._id }, { $set: { pinHash: hashPin(pin), updatedAt: new Date() } });
    invalidateUserCache(req.user!._id);
    res.json({ ok: true, message: "PIN saved." });
  });

  // Health (cheap, unauthenticated)
  router.get("/healthz", async (_req, res) => {
    try {
      await cols().meta.findOne({ _id: "global" }, { projection: { _id: 1 } });
      res.status(200).json({ ok: true, uptime: process.uptime(), time: new Date().toISOString() });
    } catch {
      res.status(503).json({ ok: false, uptime: process.uptime(), time: new Date().toISOString() });
    }
  });

  // Admin performance metrics (p50/p95/p99 per route, event-loop lag, slow Mongo commands, bid latency)
  router.get("/admin/perf", requireSession, async (req: AuthedRequest, res) => {
    const allowed =
      isSuperAdmin(req.user) ||
      Boolean(await cols().memberships.findOne({ userId: req.user!._id, role: "admin" }, { projection: { _id: 1 } }));
    if (!allowed) {
      res.status(403).json({ ok: false, message: "Admin access required." });
      return;
    }
    res.json({ ok: true, ...getPerfSnapshot() });
  });

  // --- LOCAL NETWORK MODE (LAN_MODE=1) ---
  router.get("/lan/ping", (_req, res) => {
    res.json({ ok: true, serverTime: Date.now() });
  });

  router.get("/lan/info", async (req, res) => {
    const { getLanJoinInfo, getLanQrDataUrl } = await import("./lan");
    const info = getLanJoinInfo(Number(process.env.PORT ?? 3000));
    const code = typeof req.query.code === "string" ? req.query.code.trim().toUpperCase() : "";
    const targetUrl = code ? `${info.url}/auth?lanCode=${encodeURIComponent(code)}` : info.url;
    const qrDataUrl = info.enabled ? await getLanQrDataUrl(targetUrl).catch(() => null) : null;
    res.json({ ok: true, ...info, joinUrl: targetUrl, qrDataUrl });
  });

  router.post("/lan/join", async (req, res) => {
    const { isLanMode } = await import("./lan");
    if (!isLanMode()) {
      res.status(403).json({ ok: false, message: "LAN quick-join is only enabled in LAN_MODE=1." });
      return;
    }
    const code = String(req.body?.code ?? "").trim().toUpperCase();
    const displayName = sanitizeText(String(req.body?.displayName ?? "")).slice(0, 32);
    const teamName = sanitizeText(String(req.body?.teamName ?? displayName)).slice(0, 32);
    if (!code || displayName.length < 2) {
      res.status(400).json({ ok: false, message: "League code and display name (min 2 chars) required." });
      return;
    }

    const c = cols();
    const league = await c.leagues.findOne({ code });
    if (!league) {
      res.status(404).json({ ok: false, message: "League code not found." });
      return;
    }

    const slug = normalizeUsername(displayName).replace(/[^a-z0-9]/g, "") || nanoid(6).toLowerCase();
    const email = `lan-${slug}-${league.code.toLowerCase()}@dugout.local`;
    const user = await createOrGetUserByEmail(email, displayName);
    const existingMember = await c.memberships.findOne({ leagueId: league._id, userId: user._id });
    if (!existingMember) {
      const count = await c.memberships.countDocuments({ leagueId: league._id });
      const now = new Date();
      await c.memberships.insertOne({
        _id: nanoid(12),
        leagueId: league._id,
        userId: user._id,
        role: count >= league.settings.maxManagers ? "spectator" : "manager",
        teamName: teamName || `${displayName}'s XI`,
        teamColor: TEAM_COLORS[count % TEAM_COLORS.length],
        budgetRemaining: league.settings.budget,
        squadCount: 0,
        ready: true,
        main11PlayerIds: [],
        main11LockedAt: null,
        joinedAt: now,
      });
    }

    const { token, expiresAt } = await createSession(user._id);
    setSessionCookie(res, token, expiresAt);
    res.json({ ok: true, leagueId: league._id, user: { _id: user._id, name: user.name } });
  });

  // --- SUPER ADMIN ---
  router.get("/super-admin/overview", requireSuperAdmin, async (_req, res) => {
    const c = cols();
    const [users, leagues, memberships] = await Promise.all([
      c.users
        .find({}, { projection: { pinHash: 0 } })
        .sort({ createdAt: -1 })
        .toArray(),
      c.leagues.find({}).sort({ createdAt: -1 }).toArray(),
      c.memberships.find({}, { projection: { leagueId: 1, userId: 1, role: 1 } }).toArray(),
    ]);

    const userLeagueCount = new Map<string, number>();
    const leagueMemberCount = new Map<string, number>();
    const userById = new Map(users.map((u) => [u._id, u]));

    for (const m of memberships) {
      userLeagueCount.set(m.userId, (userLeagueCount.get(m.userId) ?? 0) + 1);
      leagueMemberCount.set(m.leagueId, (leagueMemberCount.get(m.leagueId) ?? 0) + 1);
    }

    res.json({
      ok: true,
      users: users.map((u) => ({
        _id: u._id,
        name: u.name,
        username: u.username ?? null,
        email: u.email,
        hasPin: undefined,
        avatarEmoji: u.avatarEmoji,
        avatarColor: u.avatarColor,
        leagueCount: userLeagueCount.get(u._id) ?? 0,
        createdAt: u.createdAt,
      })),
      leagues: leagues.map((l) => {
        const owner = userById.get(l.ownerId);
        return {
          _id: l._id,
          name: l.name,
          code: l.code,
          status: l.status,
          ownerName: owner?.name ?? "Unknown",
          ownerUsername: owner?.username ?? null,
          memberCount: leagueMemberCount.get(l._id) ?? 0,
          createdAt: l.createdAt,
        };
      }),
    });
  });

  router.post("/super-admin/users/:userId/logout-all", requireSuperAdmin, async (req, res) => {
    const count = await deleteAllUserSessions(req.params.userId);
    res.json({ ok: true, message: `Signed out ${count} session(s).` });
  });

  router.post("/super-admin/users/:userId/reset-pin", requireSuperAdmin, async (req, res) => {
    const newPin = typeof req.body?.newPin === "string" ? req.body.newPin.trim() : "";
    if (!/^\d{4,6}$/.test(newPin)) {
      res.status(400).json({ ok: false, message: "PIN must be 4 to 6 digits." });
      return;
    }
    const userId = req.params.userId;
    const c = cols();
    const updated = await c.users.updateOne(
      { _id: userId },
      { $set: { pinHash: hashPin(newPin), updatedAt: new Date() } }
    );
    if (updated.matchedCount === 0) {
      res.status(404).json({ ok: false, message: "User not found." });
      return;
    }
    await c.sessions.deleteMany({ userId });
    res.json({ ok: true, message: "PIN reset and active sessions cleared." });
  });

  router.delete("/super-admin/leagues/:leagueId", requireSuperAdmin, async (req, res) => {
    const leagueId = req.params.leagueId;
    const c = cols();
    const league = await c.leagues.findOne({ _id: leagueId });
    if (!league) {
      res.status(404).json({ ok: false, message: "League not found." });
      return;
    }
    await Promise.all([
      c.leagues.deleteOne({ _id: leagueId }),
      c.memberships.deleteMany({ leagueId }),
      c.players.deleteMany({ leagueId }),
      c.lots.deleteMany({ leagueId }),
      c.bids.deleteMany({ leagueId }),
      c.votes.deleteMany({ leagueId }),
      c.nominations.deleteMany({ leagueId }),
      c.squadPlayers.deleteMany({ leagueId }),
      c.scoringRules.deleteMany({ leagueId }),
      c.ruleProposals.deleteMany({ leagueId }),
      c.comments.deleteMany({ leagueId }),
      c.auditLogs.deleteMany({ leagueId }),
    ]);
    res.json({ ok: true, message: `Deleted league "${league.name}".` });
  });

  // --- AUTH ---
  router.get("/auth/me", (req: AuthedRequest, res) => {
    if (!req.user) {
      res.json({ ok: true, user: null, googleEnabled: Boolean(process.env.GOOGLE_CLIENT_ID) });
      return;
    }
    res.json({
      ok: true,
      user: {
        _id: req.user._id,
        email: req.user.email,
        username: req.user.username ?? null,
        name: req.user.name,
        avatarEmoji: req.user.avatarEmoji,
        avatarColor: req.user.avatarColor,
        isSuperAdmin: isSuperAdmin(req.user),
      },
      googleEnabled: Boolean(process.env.GOOGLE_CLIENT_ID),
    });
  });

  router.post("/auth/check-username", async (req, res) => {
    const parsed = checkUsernameSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, message: parsed.error.issues[0]?.message ?? "Invalid username." });
      return;
    }
    const username = normalizeUsername(parsed.data.username);
    const existing = await cols().users.findOne({ username }, { projection: { _id: 1, name: 1 } });
    res.json({
      ok: true,
      username,
      available: !existing,
      exists: Boolean(existing),
    });
  });

  router.post("/auth/register", async (req, res) => {
    const ipKey = `reg:${req.ip ?? "anon"}`;
    if (!checkRateLimit(ipKey, 20, 60_000)) {
      res.status(429).json({ ok: false, message: "Too many attempts. Please wait a minute." });
      return;
    }
    const parsed = pinRegisterSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, message: parsed.error.issues[0]?.message ?? "Invalid input." });
      return;
    }
    try {
      const result = await createUserWithPin({
        name: sanitizeText(parsed.data.name),
        username: parsed.data.username,
        pin: parsed.data.pin,
      });
      if (!result.user) {
        res.status(409).json({ ok: false, message: result.error ?? "Username already taken." });
        return;
      }
      const { token: sessionToken, expiresAt } = await createSession(result.user._id);
      setSessionCookie(res, sessionToken, expiresAt);
      res.status(201).json({
        ok: true,
        user: {
          _id: result.user._id,
          username: result.user.username,
          name: result.user.name,
          avatarEmoji: result.user.avatarEmoji,
          avatarColor: result.user.avatarColor,
        },
      });
    } catch (err: unknown) {
      const code = (err as { code?: number }).code;
      if (code === 11000) {
        res.status(409).json({ ok: false, message: "Username is already taken. Choose another." });
        return;
      }
      res.status(500).json({ ok: false, message: (err as Error).message });
    }
  });

  router.post("/auth/login", async (req, res) => {
    const parsed = pinLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, message: parsed.error.issues[0]?.message ?? "Invalid username or PIN." });
      return;
    }
    const rateKey = `login:${req.ip ?? "anon"}:${normalizeUsername(parsed.data.username)}`;
    if (!checkRateLimit(rateKey, 15, 60_000)) {
      res.status(429).json({ ok: false, message: "Too many PIN attempts. Please wait a minute." });
      return;
    }
    const result = await authenticateUserWithPin(parsed.data.username, parsed.data.pin);
    if (!result.user) {
      res.status(401).json({ ok: false, message: result.error ?? "Invalid username or PIN code." });
      return;
    }
    const { token: sessionToken, expiresAt } = await createSession(result.user._id);
    setSessionCookie(res, sessionToken, expiresAt);
    res.json({
      ok: true,
      user: {
        _id: result.user._id,
        username: result.user.username,
        name: result.user.name,
        avatarEmoji: result.user.avatarEmoji,
        avatarColor: result.user.avatarColor,
      },
    });
  });

  router.post("/auth/magic", async (req, res) => {
    const parsed = magicLinkSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, message: "Enter a valid email address." });
      return;
    }
    try {
      const result = await issueMagicLink(parsed.data.email, parsed.data.name);
      res.json({
        ok: true,
        message: result.devVerifyUrl
          ? "Dev mode: click the instant sign-in link below."
          : "Magic sign-in link sent! Check your email.",
        devVerifyUrl: result.devVerifyUrl,
      });
    } catch (err: unknown) {
      res.status(500).json({ ok: false, message: (err as Error).message });
    }
  });

  router.get("/auth/verify", async (req, res) => {
    const token = typeof req.query.token === "string" ? req.query.token : "";
    const name = typeof req.query.name === "string" ? req.query.name : undefined;
    if (!token) {
      res.redirect("/auth?error=invalid_token");
      return;
    }
    const user = await consumeMagicLink(token, name);
    if (!user) {
      res.redirect("/auth?error=expired_token");
      return;
    }
    const { token: sessionToken, expiresAt } = await createSession(user._id);
    setSessionCookie(res, sessionToken, expiresAt);
    res.redirect("/leagues");
  });

  // Google OAuth redirect & callback
  router.get("/auth/google", (_req, res) => {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const baseUrl = process.env.AUTH_URL ?? "http://localhost:3000";
    if (!clientId) {
      res.redirect("/auth?error=google_not_configured");
      return;
    }
    const redirectUri = `${baseUrl}/api/auth/google/callback`;
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.searchParams.set("client_id", clientId);
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", "openid email profile");
    res.redirect(url.toString());
  });

  router.get("/auth/google/callback", async (req, res) => {
    const code = typeof req.query.code === "string" ? req.query.code : "";
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    const baseUrl = process.env.AUTH_URL ?? "http://localhost:3000";
    if (!code || !clientId || !clientSecret) {
      res.redirect("/auth?error=google_failed");
      return;
    }
    try {
      const tokenResp = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: `${baseUrl}/api/auth/google/callback`,
          grant_type: "authorization_code",
        }),
      });
      const tokens = (await tokenResp.json()) as { access_token?: string };
      if (!tokens.access_token) throw new Error("No access token");
      const userResp = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      });
      const profile = (await userResp.json()) as { email?: string; name?: string; sub?: string };
      if (!profile.email) throw new Error("No email in profile");
      const user = await createOrGetUserByEmail(profile.email, profile.name, profile.sub);
      const { token: sessionToken, expiresAt } = await createSession(user._id);
      setSessionCookie(res, sessionToken, expiresAt);
      res.redirect("/leagues");
    } catch {
      res.redirect("/auth?error=google_failed");
    }
  });

  router.post("/auth/logout", async (req: AuthedRequest, res) => {
    const token = req.cookies?.[SESSION_COOKIE_NAME];
    await deleteSession(token);
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  router.patch("/auth/profile", requireSession, async (req: AuthedRequest, res) => {
    const parsed = updateProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, message: "Invalid profile fields." });
      return;
    }
    await cols().users.updateOne(
      { _id: req.user!._id },
      {
        $set: {
          name: sanitizeText(parsed.data.name),
          avatarEmoji: parsed.data.avatarEmoji ?? req.user!.avatarEmoji,
          avatarColor: parsed.data.avatarColor ?? req.user!.avatarColor,
          updatedAt: new Date(),
        },
      }
    );
    invalidateUserCache(req.user!._id);
    res.json({ ok: true, message: "Profile updated." });
  });

  // --- LEAGUES (Single Global Group Mode) ---
  router.get("/leagues/global", requireSession, async (req: AuthedRequest, res) => {
    const c = cols();
    const league = await c.leagues.findOne({}, { sort: { createdAt: 1 } });
    if (!league) {
      res.json({ ok: true, league: null });
      return;
    }
    let membership = await c.memberships.findOne({ leagueId: league._id, userId: req.user!._id });
    if (!membership) {
      const count = await c.memberships.countDocuments({ leagueId: league._id });
      const now = new Date();
      membership = {
        _id: nanoid(12),
        leagueId: league._id,
        userId: req.user!._id,
        role: count >= league.settings.maxManagers ? "spectator" : "manager",
        teamName: `${req.user!.name}'s XI`,
        teamColor: TEAM_COLORS[count % TEAM_COLORS.length],
        budgetRemaining: league.settings.budget,
        squadCount: 0,
        ready: false,
        main11PlayerIds: [],
        main11LockedAt: null,
        joinedAt: now,
      };
      await c.memberships.insertOne(membership);
    }
    res.json({
      ok: true,
      league: {
        ...league,
        myRole: membership.role,
        myTeamName: membership.teamName,
      },
    });
  });

  router.get("/leagues", requireSession, async (req: AuthedRequest, res) => {
    const c = cols();
    const memberships = await c.memberships.find({ userId: req.user!._id }).toArray();
    const ids = memberships.map((m) => m.leagueId);
    const leagues = ids.length > 0 ? await c.leagues.find({ _id: { $in: ids } }).sort({ updatedAt: -1 }).toArray() : [];
    const memberMap = new Map(memberships.map((m) => [m.leagueId, m]));
    res.json({
      ok: true,
      leagues: leagues.map((l) => ({
        ...l,
        myRole: memberMap.get(l._id)?.role ?? "manager",
        myTeamName: memberMap.get(l._id)?.teamName ?? "",
      })),
    });
  });

  router.post("/leagues", requireSession, async (req: AuthedRequest, res) => {
    const parsed = createLeagueSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, message: "Invalid league input.", errors: parsed.error.flatten() });
      return;
    }
    const c = cols();
    const settings = { ...DEFAULT_LEAGUE_SETTINGS, ...(parsed.data.settings ?? {}) };
    const now = new Date();
    const leagueId = nanoid(10);
    let code = generateCode();
    while (await c.leagues.findOne({ code })) code = generateCode();

    const league: LeagueDoc = {
      _id: leagueId,
      name: sanitizeText(parsed.data.name),
      code,
      ownerId: req.user!._id,
      status: "LOBBY",
      settings,
      rulesVersion: 1,
      paused: false,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };

    const membership: MembershipDoc = {
      _id: nanoid(12),
      leagueId,
      userId: req.user!._id,
      role: "admin",
      teamName: sanitizeText(parsed.data.teamName ?? `${req.user!.name}'s XI`),
      teamColor: parsed.data.teamColor ?? TEAM_COLORS[0],
      budgetRemaining: settings.budget,
      squadCount: 0,
      ready: true,
      main11PlayerIds: [],
      main11LockedAt: null,
      joinedAt: now,
    };

    await c.leagues.insertOne(league);
    await c.memberships.insertOne(membership);
    await c.scoringRules.insertOne({
      _id: nanoid(12),
      leagueId,
      version: 1,
      rules: DEFAULT_SCORING_RULES,
      preset: "balanced",
      changedBy: req.user!._id,
      note: "Initial default rules",
      at: now,
    });
    // Auto-prefill up to 25 real IPL players per franchise from ingested Cricsheet data
    try {
      await prefillLeaguePlayersFromCricsheet({ leagueId, perTeam: 25 });
    } catch {
      // Non-fatal: admin can still click Prefill on the Player Pool page
    }
    await logAudit({ leagueId, actorId: req.user!._id, action: "league.created", details: { name: league.name } });

    res.status(201).json({ ok: true, league, membership });
  });

  router.post("/leagues/join", requireSession, async (req: AuthedRequest, res) => {
    const parsed = joinLeagueSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, message: "Enter a valid invite code." });
      return;
    }
    const c = cols();
    const league = await c.leagues.findOne({ code: parsed.data.code });
    if (!league) {
      res.status(404).json({ ok: false, message: "No league found with that code." });
      return;
    }
    const existing = await c.memberships.findOne({ leagueId: league._id, userId: req.user!._id });
    if (existing) {
      res.json({ ok: true, league, membership: existing, message: "Already a member." });
      return;
    }
    const count = await c.memberships.countDocuments({ leagueId: league._id, role: { $in: ["admin", "manager"] } });
    const role = count >= league.settings.maxManagers ? "spectator" : "manager";

    const membership: MembershipDoc = {
      _id: nanoid(12),
      leagueId: league._id,
      userId: req.user!._id,
      role,
      teamName: sanitizeText(parsed.data.teamName ?? `${req.user!.name}'s XI`),
      teamColor: parsed.data.teamColor ?? TEAM_COLORS[count % TEAM_COLORS.length],
      budgetRemaining: league.settings.budget,
      squadCount: 0,
      ready: false,
      main11PlayerIds: [],
      main11LockedAt: null,
      joinedAt: new Date(),
    };
    await c.memberships.insertOne(membership);
    await logAudit({ leagueId: league._id, actorId: req.user!._id, action: "league.member_joined", details: { role } });
    emitToLeague(league._id, "member:update", { userId: req.user!._id, teamName: membership.teamName });

    res.json({ ok: true, league, membership });
  });

  router.get("/leagues/:id", requireMember(), async (req: AuthedRequest, res) => {
    const c = cols();
    const leagueId = req.params.id;
    const [league, members, users, playerCount] = await Promise.all([
      c.leagues.findOne({ _id: leagueId }),
      c.memberships.find({ leagueId }).toArray(),
      c.users.find({}).toArray(),
      c.players.countDocuments({ leagueId, active: true }),
    ]);
    if (!league) {
      res.status(404).json({ ok: false, message: "League not found." });
      return;
    }
    const userMap = new Map(users.map((u) => [u._id, u]));
    res.json({
      ok: true,
      league,
      myMembership: req.membership,
      playerCount,
      members: members.map((m) => ({
        userId: m.userId,
        name: userMap.get(m.userId)?.name ?? "Manager",
        avatarEmoji: userMap.get(m.userId)?.avatarEmoji ?? "🏏",
        avatarColor: userMap.get(m.userId)?.avatarColor ?? "#38BDF8",
        teamName: m.teamName,
        teamColor: m.teamColor,
        role: m.role,
        ready: m.ready,
        budgetRemaining: m.budgetRemaining,
        squadCount: m.squadCount,
        main11LockedAt: m.main11LockedAt,
      })),
    });
  });

  router.patch("/leagues/:id", requireAdmin(), async (req: AuthedRequest, res) => {
    const c = cols();
    const leagueId = req.params.id;
    const league = await c.leagues.findOne({ _id: leagueId });
    if (!league) {
      res.status(404).json({ ok: false, message: "League not found." });
      return;
    }
    const settingsParsed = leagueSettingsSchema.partial().safeParse(req.body.settings ?? {});
    if (!settingsParsed.success) {
      res.status(400).json({ ok: false, message: "Invalid settings." });
      return;
    }
    const nextSettings = { ...league.settings, ...settingsParsed.data };
    const nextName = req.body.name ? sanitizeText(String(req.body.name)) : league.name;

    await c.leagues.updateOne(
      { _id: leagueId },
      { $set: { name: nextName, settings: nextSettings, updatedAt: new Date() }, $inc: { version: 1 } }
    );
    if (["SETUP", "LOBBY"].includes(league.status) && settingsParsed.data.budget !== undefined) {
      await c.memberships.updateMany({ leagueId }, { $set: { budgetRemaining: nextSettings.budget } });
    }
    await logAudit({ leagueId, actorId: req.user!._id, action: "league.settings_updated", details: settingsParsed.data });
    emitToLeague(leagueId, "auction:state", await auctionService.getSnapshot(leagueId));
    res.json({ ok: true, settings: nextSettings });
  });

  router.post("/leagues/:id/ready", requireMember(), async (req: AuthedRequest, res) => {
    const ready = Boolean(req.body?.ready);
    await cols().memberships.updateOne(
      { leagueId: req.params.id, userId: req.user!._id },
      { $set: { ready } }
    );
    emitToLeague(req.params.id, "member:update", { userId: req.user!._id, ready });
    res.json({ ok: true, ready });
  });

  router.post("/leagues/:id/invite/rotate", requireAdmin(), async (req: AuthedRequest, res) => {
    const code = generateCode();
    await cols().leagues.updateOne({ _id: req.params.id }, { $set: { code, updatedAt: new Date() } });
    await logAudit({ leagueId: req.params.id, actorId: req.user!._id, action: "league.invite_rotated" });
    res.json({ ok: true, code });
  });

  router.post("/leagues/:id/transfer-admin", requireAdmin(), async (req: AuthedRequest, res) => {
    const targetUserId = String(req.body?.targetUserId ?? "");
    const c = cols();
    const target = await c.memberships.findOne({ leagueId: req.params.id, userId: targetUserId });
    if (!target) {
      res.status(404).json({ ok: false, message: "Member not found." });
      return;
    }
    await c.memberships.updateOne({ _id: req.membership!._id }, { $set: { role: "manager" } });
    await c.memberships.updateOne({ _id: target._id }, { $set: { role: "admin" } });
    await c.leagues.updateOne({ _id: req.params.id }, { $set: { ownerId: targetUserId } });
    await logAudit({ leagueId: req.params.id, actorId: req.user!._id, action: "league.admin_transferred", targetId: targetUserId });
    res.json({ ok: true });
  });

  router.post("/leagues/:id/start-season", requireAdmin(), async (req: AuthedRequest, res) => {
    const c = cols();
    const leagueId = req.params.id;
    const members = await c.memberships.find({ leagueId }).toArray();
    const sqs = await c.squadPlayers.find({ leagueId }).toArray();
    // Auto-select top 11 highest priced players for any manager who hasn't locked Main 11
    for (const m of members) {
      if (m.role === "spectator" || m.main11LockedAt) continue;
      const owned = sqs.filter((s) => s.userId === m.userId).sort((a, b) => b.price - a.price);
      const autoIds = owned.slice(0, 11).map((s) => s.playerId);
      await c.memberships.updateOne(
        { _id: m._id },
        { $set: { main11PlayerIds: autoIds, main11LockedAt: new Date() } }
      );
    }
    await c.leagues.updateOne(
      { _id: leagueId },
      { $set: { status: "SEASON", updatedAt: new Date() }, $inc: { version: 1 } }
    );
    clearStandingsCache(leagueId);
    await logAudit({ leagueId, actorId: req.user!._id, action: "league.season_started" });
    res.json({ ok: true, message: "Season started! Unlocked Main 11s were auto-locked." });
  });

  // --- PLAYERS ---
  router.get("/leagues/:id/players", requireMember(), async (req: AuthedRequest, res) => {
    const c = cols();
    const filter: Record<string, unknown> = { leagueId: req.params.id, active: true };
    if (req.query.franchise && req.query.franchise !== "ALL") filter.franchise = String(req.query.franchise);
    if (req.query.role && req.query.role !== "ALL") filter.role = String(req.query.role);
    if (req.query.mappingStatus && req.query.mappingStatus !== "ALL") {
      filter.mappingStatus = String(req.query.mappingStatus);
    }
    let players = await c.players.find(filter).sort({ franchise: 1, basePrice: -1, name: 1 }).toArray();
    if (req.query.q) {
      const q = String(req.query.q).toLowerCase();
      players = players.filter((p) => p.name.toLowerCase().includes(q) || p.franchise.toLowerCase().includes(q));
    }
    res.json({ ok: true, players });
  });

  router.post("/leagues/:id/players", requireAdmin(), async (req: AuthedRequest, res) => {
    const parsed = playerInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, message: "Invalid player data." });
      return;
    }
    const league = await cols().leagues.findOne({ _id: req.params.id });
    const player: PlayerDoc = {
      _id: nanoid(12),
      leagueId: req.params.id,
      name: sanitizeText(parsed.data.name),
      franchise: normalizeFranchise(parsed.data.franchise),
      role: parsed.data.role,
      nationality: parsed.data.nationality,
      basePrice: parsed.data.basePrice ?? league?.settings.defaultBasePrice ?? 0.2,
      cricsheetId: parsed.data.cricsheetId ?? null,
      mappingStatus: parsed.data.cricsheetId ? "mapped" : "unmatched",
      active: true,
      createdAt: new Date(),
    };
    await cols().players.insertOne(player);
    await logAudit({ leagueId: req.params.id, actorId: req.user!._id, action: "player.added", targetId: player._id, details: { name: player.name } });
    res.status(201).json({ ok: true, player });
  });

  router.post("/leagues/:id/players/import", requireAdmin(), async (req: AuthedRequest, res) => {
    const csvText = String(req.body?.csv ?? "");
    const dryRun = Boolean(req.body?.dryRun);
    if (!csvText.trim()) {
      res.status(400).json({ ok: false, message: "Paste or upload CSV text." });
      return;
    }
    const league = await cols().leagues.findOne({ _id: req.params.id });
    const defaultBase = league?.settings.defaultBasePrice ?? 0.2;

    try {
      const records = parseCsv(csvText, { columns: true, skip_empty_lines: true, trim: true }) as Record<string, string>[];
      const valid: PlayerDoc[] = [];
      const errors: string[] = [];

      records.forEach((row, idx) => {
        const name = row.name ?? row.Name ?? "";
        const franchise = row.franchise ?? row.Franchise ?? row.team ?? row.Team ?? "";
        const roleRaw = (row.role ?? row.Role ?? "Batter").trim();
        const roleMap: Record<string, PlayerDoc["role"]> = {
          batter: "Batter",
          batsman: "Batter",
          bowler: "Bowler",
          "all-rounder": "All-rounder",
          allrounder: "All-rounder",
          wicketkeeper: "Wicketkeeper",
          wk: "Wicketkeeper",
        };
        const role = roleMap[roleRaw.toLowerCase()];
        if (!name || !franchise || !role) {
          errors.push(`Row ${idx + 2}: invalid name, franchise, or role (${roleRaw}).`);
          return;
        }
        const bpRaw = row.basePrice ?? row.base_price ?? row.BasePrice;
        const bp = bpRaw ? Number(bpRaw) : defaultBase;
        const cricId = (row.cricsheetId ?? row.cricsheet_id ?? "").trim() || null;

        valid.push({
          _id: nanoid(12),
          leagueId: req.params.id,
          name: sanitizeText(name),
          franchise: normalizeFranchise(franchise),
          role,
          nationality: row.nationality ?? row.Nationality ?? undefined,
          basePrice: Number.isFinite(bp) && bp > 0 ? bp : defaultBase,
          cricsheetId: cricId,
          mappingStatus: cricId ? "mapped" : "unmatched",
          active: true,
          createdAt: new Date(),
        });
      });

      if (!dryRun && valid.length > 0) {
        await cols().players.insertMany(valid);
        if (isMatchDataEnabled()) {
          const { autoMapUnmappedPlayers } = await import("../ingest");
          await autoMapUnmappedPlayers();
        }
        await logAudit({
          leagueId: req.params.id,
          actorId: req.user!._id,
          action: "player.csv_import",
          details: { imported: valid.length, errors: errors.length },
        });
      }

      res.json({ ok: true, dryRun, count: valid.length, errors, preview: valid.slice(0, 15) });
    } catch (err: unknown) {
      res.status(400).json({ ok: false, message: `CSV parse error: ${(err as Error).message}` });
    }
  });

  router.post("/leagues/:id/players/prefill-ipl", requireAdmin(), async (req: AuthedRequest, res) => {
    if (!isMatchDataEnabled()) {
      res.status(503).json({
        ok: false,
        status: "disabled",
        message: "Cricsheet prefill is disabled (MATCH_DATA_ENABLED=false). Use the IPL 2027 catalog or CSV import.",
      });
      return;
    }
    try {
      const perTeamRaw = Number(req.body?.perTeam ?? 25);
      const perTeam = Number.isFinite(perTeamRaw) && perTeamRaw > 0 && perTeamRaw <= 30 ? Math.floor(perTeamRaw) : 25;
      const season = typeof req.body?.season === "string" && req.body.season.trim() ? req.body.season.trim() : undefined;
      const result = await prefillLeaguePlayersFromCricsheet({
        leagueId: req.params.id,
        perTeam,
        season,
      });
      await logAudit({
        leagueId: req.params.id,
        actorId: req.user!._id,
        action: "player.prefill_ipl",
        details: result,
      });
      res.json({ ok: true, ...result });
    } catch (err: unknown) {
      res.status(500).json({ ok: false, message: (err as Error).message });
    }
  });

  // --- ADMIN PLAYER MANAGEMENT (edit, bulk move, export, history, delete guard) ---
  router.get("/leagues/:id/players/export", requireMember(), async (req: AuthedRequest, res) => {
    const players = await cols()
      .players.find({ leagueId: req.params.id, active: true })
      .sort({ franchise: 1, name: 1 })
      .toArray();
    const header = "name,franchise,role,nationality,iplStatus,iplPriceCr,basePrice\n";
    const rows = players
      .map(
        (p) =>
          `"${p.name.replace(/"/g, '""')}",${p.franchise},${p.role},"${(p.nationality ?? "").replace(/"/g, '""')}","${(p.iplStatus ?? "").replace(/"/g, '""')}",${p.iplPriceCr ?? ""},${p.basePrice}`
      )
      .join("\n");
    res.setHeader("Content-Type", "text/csv");
    res.setHeader("Content-Disposition", `attachment; filename="players-${req.params.id}.csv"`);
    res.send(header + rows);
  });

  router.patch("/leagues/:id/players/:playerId", requireAdmin(), async (req: AuthedRequest, res) => {
    const c = cols();
    const existing = await c.players.findOne({ _id: req.params.playerId, leagueId: req.params.id });
    if (!existing) {
      res.status(404).json({ ok: false, message: "Player not found." });
      return;
    }

    const expectedVersion = typeof req.body?.expectedVersion === "number" ? req.body.expectedVersion : null;
    const currentVersion = existing.version ?? 1;
    if (expectedVersion !== null && expectedVersion !== currentVersion) {
      res.status(409).json({
        ok: false,
        code: "VERSION_CONFLICT",
        message: "Another admin edited this player. Refresh and try again.",
        currentVersion,
      });
      return;
    }

    const patch: Partial<PlayerDoc> = { updatedAt: new Date() };
    const changes: Record<string, { from: unknown; to: unknown }> = {};

    if (typeof req.body?.name === "string" && req.body.name.trim()) {
      const next = sanitizeText(req.body.name.trim());
      if (next !== existing.name) {
        patch.name = next;
        changes.name = { from: existing.name, to: next };
      }
    }
    if (typeof req.body?.franchise === "string" && req.body.franchise.trim()) {
      const next = normalizeFranchise(req.body.franchise.trim());
      if (next !== existing.franchise) {
        patch.franchise = next;
        changes.franchise = { from: existing.franchise, to: next };
      }
    }
    const validRoles = new Set<PlayerDoc["role"]>(["Batter", "Bowler", "All-rounder", "Wicketkeeper"]);
    if (typeof req.body?.role === "string" && validRoles.has(req.body.role as PlayerDoc["role"])) {
      const next = req.body.role as PlayerDoc["role"];
      if (next !== existing.role) {
        patch.role = next;
        changes.role = { from: existing.role, to: next };
      }
    }
    if (typeof req.body?.nationality === "string") {
      const next = sanitizeText(req.body.nationality.trim());
      if (next !== (existing.nationality ?? "")) {
        patch.nationality = next;
        changes.nationality = { from: existing.nationality ?? "", to: next };
      }
    }
    if (typeof req.body?.iplStatus === "string") {
      const next = sanitizeText(req.body.iplStatus.trim());
      if (next !== (existing.iplStatus ?? "")) {
        patch.iplStatus = next;
        changes.iplStatus = { from: existing.iplStatus ?? "", to: next };
      }
    }
    if (typeof req.body?.iplPriceCr === "number" && Number.isFinite(req.body.iplPriceCr) && req.body.iplPriceCr >= 0) {
      if (req.body.iplPriceCr !== existing.iplPriceCr) {
        patch.iplPriceCr = req.body.iplPriceCr;
        changes.iplPriceCr = { from: existing.iplPriceCr ?? null, to: req.body.iplPriceCr };
      }
    }
    if (typeof req.body?.basePrice === "number" && Number.isFinite(req.body.basePrice) && req.body.basePrice > 0) {
      if (req.body.basePrice !== existing.basePrice) {
        patch.basePrice = req.body.basePrice;
        patch.basePriceOverride = req.body.basePrice;
        changes.basePrice = { from: existing.basePrice, to: req.body.basePrice };
      }
    }
    if (typeof req.body?.active === "boolean" && req.body.active !== existing.active) {
      patch.active = req.body.active;
      changes.active = { from: existing.active, to: req.body.active };
    }

    const updated = await c.players.findOneAndUpdate(
      { _id: existing._id, leagueId: req.params.id },
      { $set: patch, $inc: { version: 1 } },
      { returnDocument: "after" }
    );
    await logAudit({
      leagueId: req.params.id,
      actorId: req.user!._id,
      action: "player.updated",
      targetId: existing._id,
      details: { actorName: req.user!.name, playerName: existing.name, changes },
    });
    res.json({ ok: true, player: updated, changes });
  });

  router.post("/leagues/:id/players/bulk", requireAdmin(), async (req: AuthedRequest, res) => {
    const playerIds = Array.isArray(req.body?.playerIds) ? (req.body.playerIds as string[]) : [];
    if (playerIds.length === 0) {
      res.status(400).json({ ok: false, message: "Select at least one player." });
      return;
    }
    const patch: Partial<PlayerDoc> = { updatedAt: new Date() };
    if (typeof req.body?.franchise === "string" && req.body.franchise.trim()) {
      patch.franchise = normalizeFranchise(req.body.franchise.trim());
    }
    if (typeof req.body?.active === "boolean") {
      patch.active = req.body.active;
    }
    const result = await cols().players.updateMany(
      { leagueId: req.params.id, _id: { $in: playerIds } },
      { $set: patch, $inc: { version: 1 } }
    );
    await logAudit({
      leagueId: req.params.id,
      actorId: req.user!._id,
      action: "player.bulk_updated",
      details: { actorName: req.user!.name, count: result.modifiedCount, playerIds, patch },
    });
    res.json({ ok: true, modifiedCount: result.modifiedCount });
  });

  router.get("/leagues/:id/players/:playerId/history", requireMember(), async (req: AuthedRequest, res) => {
    const logs = await cols()
      .auditLogs.find({ leagueId: req.params.id, targetId: req.params.playerId })
      .sort({ at: -1 })
      .limit(50)
      .toArray();
    res.json({ ok: true, history: logs });
  });

  router.delete("/leagues/:id/players/:playerId", requireAdmin(), async (req: AuthedRequest, res) => {
    const c = cols();
    const league = await c.leagues.findOne({ _id: req.params.id });
    const owned = await c.squadPlayers.findOne({ leagueId: req.params.id, playerId: req.params.playerId });
    if (owned && league && league.status !== "SETUP" && league.status !== "LOBBY") {
      res.status(409).json({
        ok: false,
        code: "PLAYER_OWNED",
        message: "This player belongs to a team. Deactivate or replace them instead of deleting.",
      });
      return;
    }
    await c.players.updateOne(
      { _id: req.params.playerId, leagueId: req.params.id },
      { $set: { active: false, updatedAt: new Date() }, $inc: { version: 1 } }
    );
    await logAudit({
      leagueId: req.params.id,
      actorId: req.user!._id,
      action: "player.removed",
      targetId: req.params.playerId,
      details: { actorName: req.user!.name },
    });
    res.json({ ok: true });
  });

  router.patch("/leagues/:id/players/:playerId/map", requireAdmin(), async (req: AuthedRequest, res) => {
    const cricsheetId = String(req.body?.cricsheetId ?? "").trim();
    if (!cricsheetId) {
      res.status(400).json({ ok: false, message: "cricsheetId required." });
      return;
    }
    await cols().players.updateOne(
      { _id: req.params.playerId, leagueId: req.params.id },
      { $set: { cricsheetId, mappingStatus: "mapped" } }
    );
    clearStandingsCache(req.params.id);
    await logAudit({
      leagueId: req.params.id,
      actorId: req.user!._id,
      action: "player.mapped",
      targetId: req.params.playerId,
      details: { cricsheetId },
    });
    res.json({ ok: true });
  });

  // Search known cricsheet players from stats for mapping queue dropdown
  router.get("/leagues/:id/mapping-candidates", requireAdmin(), async (req: AuthedRequest, res) => {
    const q = normalizePlayerName(String(req.query.q ?? ""));
    const agg = await cols()
      .playerMatchStats.aggregate<{ _id: string; name: string; team: string }>([
        { $group: { _id: "$cricsheetPlayerId", name: { $first: "$name" }, team: { $first: "$team" } } },
        { $limit: 500 },
      ])
      .toArray();
    const filtered = q ? agg.filter((r) => normalizePlayerName(r.name).includes(q)).slice(0, 20) : agg.slice(0, 20);
    res.json({ ok: true, candidates: filtered });
  });

  // --- AUCTION ---
  router.get("/leagues/:id/auction/snapshot", requireMember(), async (req: AuthedRequest, res) => {
    try {
      const snapshot = await auctionService.getSnapshot(req.params.id, req.user!._id);
      res.json({ ok: true, snapshot });
    } catch (err: unknown) {
      res.status(404).json({ ok: false, message: (err as Error).message });
    }
  });

  router.post("/leagues/:id/auction/start", requireAdmin(), async (req: AuthedRequest, res) => {
    const ack = await auctionService.startRound(req.params.id, req.user!._id);
    res.status(ack.ok ? 200 : 400).json(ack);
  });

  router.post("/leagues/:id/auction/bid", requireMember(), async (req: AuthedRequest, res) => {
    if (!checkRateLimit(`bid:${req.user!._id}`, 10, 2000)) {
      res.status(429).json({ ok: false, code: "RATE_LIMIT", message: "Too many bids. Slow down." });
      return;
    }
    const parsed = placeBidSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, code: "INVALID_AMOUNT", message: "Invalid bid payload." });
      return;
    }
    const ack = await auctionService.placeBid({
      leagueId: req.params.id,
      userId: req.user!._id,
      ...parsed.data,
    });
    res.status(ack.ok ? 200 : 409).json(ack);
  });

  router.post("/leagues/:id/auction/skip", requireMember(), async (req: AuthedRequest, res) => {
    const parsed = castVoteSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, message: "Invalid vote." });
      return;
    }
    const ack = await auctionService.proposeOrCastSkipVote(
      req.params.id,
      req.user!._id,
      parsed.data.subjectId,
      parsed.data.choice
    );
    res.status(ack.ok ? 200 : 400).json(ack);
  });

  router.post("/leagues/:id/auction/end-vote/open", requireMember(), async (req: AuthedRequest, res) => {
    const ack = await auctionService.openEndVote(req.params.id, req.user!._id);
    res.status(ack.ok ? 200 : 400).json(ack);
  });

  router.post("/leagues/:id/auction/end-vote/cast", requireMember(), async (req: AuthedRequest, res) => {
    const choice = req.body?.choice === "no" ? "no" : "yes";
    const ack = await auctionService.castEndVote(req.params.id, req.user!._id, choice);
    res.status(ack.ok ? 200 : 400).json(ack);
  });

  router.post("/leagues/:id/auction/pause", requireAdmin(), async (req: AuthedRequest, res) => {
    res.json(await auctionService.pause(req.params.id, req.user!._id));
  });

  router.post("/leagues/:id/auction/resume", requireAdmin(), async (req: AuthedRequest, res) => {
    res.json(await auctionService.resume(req.params.id, req.user!._id));
  });

  router.post("/leagues/:id/auction/extend", requireAdmin(), async (req: AuthedRequest, res) => {
    const sec = Math.min(30, Math.max(5, Number(req.body?.seconds ?? 10)));
    res.json(await auctionService.extendTimer(req.params.id, req.user!._id, sec));
  });

  router.post("/leagues/:id/auction/undo", requireAdmin(), async (req: AuthedRequest, res) => {
    const ack = await auctionService.undoLastSale(req.params.id, req.user!._id);
    res.status(ack.ok ? 200 : 400).json(ack);
  });

  router.post("/leagues/:id/auction/end-round", requireAdmin(), async (req: AuthedRequest, res) => {
    res.json(await auctionService.endRound(req.params.id, req.user!._id));
  });

  router.get("/leagues/:id/auction/unsold", requireMember(), async (req: AuthedRequest, res) => {
    const c = cols();
    const leagueId = req.params.id;
    const [unsoldLots, nominations, players] = await Promise.all([
      c.lots.find({ leagueId, round: 1, status: { $in: ["UNSOLD", "SKIPPED"] } }).toArray(),
      c.nominations.find({ leagueId }).toArray(),
      c.players.find({ leagueId }).toArray(),
    ]);
    const pMap = new Map(players.map((p) => [p._id, p]));
    const nomMap = new Map(nominations.map((n) => [n.playerId, n]));
    res.json({
      ok: true,
      unsold: unsoldLots.map((l) => ({
        lotId: l._id,
        status: l.status,
        player: pMap.get(l.playerId) ?? null,
        nominated: nomMap.has(l.playerId),
        nominatedBy: nomMap.get(l.playerId)?.nominatedBy ?? null,
      })),
      myNominationCount: nominations.filter((n) => n.nominatedBy === req.user!._id).length,
      queueCount: nominations.length,
    });
  });

  router.post("/leagues/:id/auction/nominate", requireMember(), async (req: AuthedRequest, res) => {
    const parsed = nominateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, message: "Invalid playerId." });
      return;
    }
    const ack = await auctionService.nominate(req.params.id, req.user!._id, parsed.data.playerId);
    res.status(ack.ok ? 200 : 400).json(ack);
  });

  router.delete("/leagues/:id/auction/nominate/:playerId", requireMember(), async (req: AuthedRequest, res) => {
    res.json(await auctionService.unnominate(req.params.id, req.user!._id, req.params.playerId));
  });

  router.post("/leagues/:id/auction/start-round2", requireAdmin(), async (req: AuthedRequest, res) => {
    const ack = await auctionService.startRound2(req.params.id, req.user!._id);
    res.status(ack.ok ? 200 : 400).json(ack);
  });

  // --- SQUADS & MAIN 11 ---
  async function loadTeamSquad(leagueId: string, targetUserId: string, viewerUserId: string) {
    const c = cols();
    const [league, member, user, standings] = await Promise.all([
      c.leagues.findOne({ _id: leagueId }),
      c.memberships.findOne({ leagueId, userId: targetUserId }),
      c.users.findOne({ _id: targetUserId }),
      getLeagueStandings(leagueId),
    ]);
    if (!league || !member) return null;

    const isOwner = targetUserId === viewerUserId;
    const hideMain11 =
      !isOwner &&
      league.settings.hideMain11UntilLock &&
      !member.main11LockedAt &&
      !["SEASON", "COMPLETE"].includes(league.status);

    const ownedPlayers = standings.players
      .filter((p) => p.ownerId === targetUserId)
      .map((p) => ({
        ...p,
        isMain11: hideMain11 ? false : p.isMain11,
      }));

    return {
      leagueStatus: league.status,
      hideMain11,
      settings: {
        minSquad: league.settings.minSquad,
        maxSquad: league.settings.maxSquad,
        requireWkInMain11: league.settings.requireWkInMain11,
        minBowlersInMain11: league.settings.minBowlersInMain11,
      },
      team: {
        userId: member.userId,
        managerName: user?.name ?? "Manager",
        teamName: member.teamName,
        teamColor: member.teamColor,
        budgetRemaining: member.budgetRemaining,
        squadCount: member.squadCount,
        main11PlayerIds: hideMain11 ? [] : member.main11PlayerIds,
        main11LockedAt: member.main11LockedAt,
      },
      players: ownedPlayers,
    };
  }

  router.get("/leagues/:id/squad", requireMember(), async (req: AuthedRequest, res) => {
    const data = await loadTeamSquad(req.params.id, req.user!._id, req.user!._id);
    if (!data) {
      res.status(404).json({ ok: false, message: "Squad not found." });
      return;
    }
    res.json({ ok: true, ...data });
  });

  router.get("/leagues/:id/teams/:userId", requireMember(), async (req: AuthedRequest, res) => {
    const data = await loadTeamSquad(req.params.id, req.params.userId, req.user!._id);
    if (!data) {
      res.status(404).json({ ok: false, message: "Team not found." });
      return;
    }
    res.json({ ok: true, ...data });
  });

  router.put("/leagues/:id/squad/main11", requireMember(), async (req: AuthedRequest, res) => {
    const parsed = main11Schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, message: "Invalid Main 11 list." });
      return;
    }
    const c = cols();
    const member = req.membership!;
    if (member.main11LockedAt) {
      res.status(400).json({ ok: false, message: "Main 11 is already locked and cannot be edited." });
      return;
    }
    const uniqueIds = [...new Set(parsed.data.playerIds)];
    const owned = await c.squadPlayers.find({ leagueId: req.params.id, userId: req.user!._id }).toArray();
    const ownedSet = new Set(owned.map((s) => s.playerId));
    if (uniqueIds.some((pid) => !ownedSet.has(pid))) {
      res.status(400).json({ ok: false, message: "You can only select players from your own squad." });
      return;
    }
    await c.memberships.updateOne({ _id: member._id }, { $set: { main11PlayerIds: uniqueIds } });
    clearStandingsCache(req.params.id);
    res.json({ ok: true, main11PlayerIds: uniqueIds });
  });

  router.post("/leagues/:id/squad/main11/lock", requireMember(), async (req: AuthedRequest, res) => {
    const c = cols();
    const member = req.membership!;
    if (member.main11LockedAt) {
      res.status(400).json({ ok: false, message: "Main 11 is already locked." });
      return;
    }
    const league = await c.leagues.findOne({ _id: req.params.id });
    if (!league) {
      res.status(404).json({ ok: false, message: "League not found." });
      return;
    }
    if (member.main11PlayerIds.length !== 11) {
      res.status(400).json({ ok: false, message: "Select exactly 11 players before locking." });
      return;
    }
    const selectedPlayers = await c.players.find({ _id: { $in: member.main11PlayerIds } }).toArray();
    if (league.settings.requireWkInMain11 && !selectedPlayers.some((p) => p.role === "Wicketkeeper")) {
      res.status(400).json({ ok: false, message: "Select at least 1 Wicketkeeper." });
      return;
    }
    const bowlerCount = selectedPlayers.filter((p) => p.role === "Bowler").length;
    if (bowlerCount < league.settings.minBowlersInMain11) {
      res.status(400).json({ ok: false, message: `Select at least ${league.settings.minBowlersInMain11} Bowlers.` });
      return;
    }

    const lockedAt = new Date();
    await c.memberships.updateOne({ _id: member._id }, { $set: { main11LockedAt: lockedAt } });
    clearStandingsCache(req.params.id);
    await logAudit({ leagueId: req.params.id, actorId: req.user!._id, action: "squad.main11_locked" });
    res.json({ ok: true, lockedAt: lockedAt.toISOString() });
  });

  // --- SCORING RULES ---
  router.get("/leagues/:id/rules", requireMember(), async (req: AuthedRequest, res) => {
    const history = await cols().scoringRules.find({ leagueId: req.params.id }).sort({ version: -1 }).toArray();
    const current = history[0] ?? { version: 1, rules: DEFAULT_SCORING_RULES, preset: "balanced" };
    res.json({
      ok: true,
      current,
      history,
      presets: {
        balanced: getPresetRules("balanced"),
        batter: getPresetRules("batter"),
        bowler: getPresetRules("bowler"),
      },
    });
  });

  router.post("/leagues/:id/rules/preview", requireMember(), async (req: AuthedRequest, res) => {
    const parsed = updateRulesSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, message: "Invalid rule set." });
      return;
    }
    const [before, after] = await Promise.all([
      getLeagueStandings(req.params.id),
      getLeagueStandings(req.params.id, parsed.data.rules as typeof DEFAULT_SCORING_RULES),
    ]);
    res.json({
      ok: true,
      before: before.standings.map((t) => ({ userId: t.userId, teamName: t.teamName, rank: t.rank, totalPoints: t.totalPoints })),
      after: after.standings.map((t) => ({ userId: t.userId, teamName: t.teamName, rank: t.rank, totalPoints: t.totalPoints })),
    });
  });

  router.put("/leagues/:id/rules", requireMember(), async (req: AuthedRequest, res) => {
    const parsed = updateRulesSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, message: "Invalid rule set." });
      return;
    }
    const c = cols();
    const league = await c.leagues.findOne({ _id: req.params.id });
    if (!league) {
      res.status(404).json({ ok: false, message: "League not found." });
      return;
    }
    if (league.settings.freezeRulesAtSeasonStart && ["SEASON", "COMPLETE"].includes(league.status)) {
      res.status(400).json({ ok: false, code: "FROZEN", message: "Rules are frozen because the season has started." });
      return;
    }

    if (league.settings.rulePermissionMode === "majority") {
      const ack = await createRuleProposal({
        leagueId: req.params.id,
        userId: req.user!._id,
        userName: req.user!.name,
        rules: parsed.data.rules as typeof DEFAULT_SCORING_RULES,
        preset: parsed.data.preset,
        note: parsed.data.note,
      });
      if (ack.ok && ack.code === "PASSED") {
        emitToLeague(req.params.id, "leaderboard:updated", { proposal: true });
      }
      res.status(ack.ok ? 200 : 400).json({ ...ack, mode: "majority", proposal: ack.data?.proposal });
      return;
    }

    if (req.membership?.role !== "admin") {
      res.status(403).json({ ok: false, code: "FORBIDDEN", message: "Admin access required to update rules directly." });
      return;
    }

    const nextVersion = league.rulesVersion + 1;
    const doc = {
      _id: nanoid(12),
      leagueId: req.params.id,
      version: nextVersion,
      rules: parsed.data.rules as typeof DEFAULT_SCORING_RULES,
      preset: parsed.data.preset ?? "custom",
      changedBy: req.user!._id,
      note: parsed.data.note,
      at: new Date(),
    };
    await c.scoringRules.insertOne(doc);
    await c.leagues.updateOne(
      { _id: req.params.id },
      { $set: { rulesVersion: nextVersion, updatedAt: new Date() }, $inc: { version: 1 } }
    );
    clearStandingsCache(req.params.id);
    precomputeLeagueStandings(req.params.id).catch(() => {});
    await logAudit({ leagueId: req.params.id, actorId: req.user!._id, action: "rules.updated", details: { version: nextVersion, note: parsed.data.note } });
    await notifyLeague(req.params.id, {
      category: "rules",
      title: `Scoring rules updated (v${nextVersion})`,
      body: parsed.data.note || "Leaderboard has been recalculated instantly.",
      link: `/leagues/${req.params.id}`,
    });
    emitToLeague(req.params.id, "leaderboard:updated", { rulesVersion: nextVersion });
    res.json({ ok: true, mode: "admin", rulesVersion: nextVersion, rules: doc });
  });

  router.get("/leagues/:id/rules/proposals", requireMember(), async (req: AuthedRequest, res) => {
    await expireStaleProposals(req.params.id);
    const proposals = await cols()
      .ruleProposals.find({ leagueId: req.params.id })
      .sort({ createdAt: -1 })
      .limit(20)
      .toArray();
    const before = await getLeagueStandings(req.params.id);
    const enriched = await Promise.all(
      proposals.map(async (p) => {
        const voteVals = Object.values(p.votes ?? {});
        const yesCount = voteVals.filter((v) => v === "yes").length;
        const noCount = voteVals.filter((v) => v === "no").length;
        const needed = Math.floor(p.managerCount / 2) + 1;
        let preview = null;
        if (p.status === "OPEN") {
          const after = await getLeagueStandings(req.params.id, p.rules);
          preview = {
            before: before.standings.map((t) => ({ userId: t.userId, teamName: t.teamName, rank: t.rank, totalPoints: t.totalPoints })),
            after: after.standings.map((t) => ({ userId: t.userId, teamName: t.teamName, rank: t.rank, totalPoints: t.totalPoints })),
          };
        }
        return {
          ...p,
          yesCount,
          noCount,
          needed,
          myVote: p.votes?.[req.user!._id] ?? null,
          preview,
        };
      })
    );
    res.json({ ok: true, proposals: enriched });
  });

  router.post("/leagues/:id/rules/proposals/:proposalId/vote", requireMember(), async (req: AuthedRequest, res) => {
    const parsed = ruleVoteSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, message: "Invalid vote choice." });
      return;
    }
    const ack = await castRuleVote({
      leagueId: req.params.id,
      proposalId: req.params.proposalId,
      userId: req.user!._id,
      choice: parsed.data.choice,
      onApplied: (v) => emitToLeague(req.params.id, "leaderboard:updated", { rulesVersion: v }),
    });
    res.status(ack.ok ? 200 : 400).json(ack);
  });

  router.post("/leagues/:id/rules/proposals/:proposalId/withdraw", requireMember(), async (req: AuthedRequest, res) => {
    const ack = await withdrawRuleProposal({
      leagueId: req.params.id,
      proposalId: req.params.proposalId,
      userId: req.user!._id,
      isAdmin: req.membership?.role === "admin",
    });
    res.status(ack.ok ? 200 : 400).json(ack);
  });

  // --- SEASON / STANDINGS / MATCHES / REGRET / H2H / CHARTS / RECAP ---
  router.get("/leagues/:id/standings", requireMember(), async (req: AuthedRequest, res) => {
    const c = cols();
    if (!isMatchDataEnabled()) {
      const members = await c.memberships.find({ leagueId: req.params.id }).toArray();
      const season = getSeasonStatus();
      res.json({
        ok: true,
        status: "pending",
        season,
        rulesVersion: 1,
        statsVersion: 0,
        lastIngestedAt: null,
        matchCount: 0,
        standings: members.map((m, i) => ({
          rank: i + 1,
          rankDelta: 0,
          userId: m.userId,
          teamName: m.teamName,
          teamColor: m.teamColor,
          totalPoints: 0,
          lastMatchPoints: 0,
          gapToLeader: 0,
          main11Points: 0,
          totalWickets: 0,
          totalRuns: 0,
          budgetSpent: 0,
          squadCount: m.squadCount,
          budgetRemaining: m.budgetRemaining,
          pointsPerCr: 0,
        })),
        players: [],
        unownedPlayers: [],
      });
      return;
    }
    const data = await getLeagueStandings(req.params.id);
    const etag = `W/"st-${req.params.id}-r${data.rulesVersion}-s${data.statsVersion}"`;
    res.setHeader("Cache-Control", "private, max-age=15, stale-while-revalidate=60");
    res.setHeader("ETag", etag);
    if (req.headers["if-none-match"] === etag) {
      res.status(304).end();
      return;
    }
    res.json({ ok: true, ...data });
  });

  router.get("/leagues/:id/regret", requireMember(), async (req: AuthedRequest, res) => {
    const c = cols();
    if (!isMatchDataEnabled()) {
      const members = await c.memberships.find({ leagueId: req.params.id }).toArray();
      const season = getSeasonStatus();
      res.json({
        ok: true,
        status: "pending",
        season,
        rulesVersion: 1,
        statsVersion: 0,
        lastIngestedAt: null,
        matchCount: 0,
        standings: members.map((m, i) => ({
          rank: i + 1,
          rankDelta: 0,
          userId: m.userId,
          teamName: m.teamName,
          teamColor: m.teamColor,
          totalPoints: 0,
          lastMatchPoints: 0,
          gapToLeader: 0,
          main11Points: 0,
          totalWickets: 0,
          totalRuns: 0,
          budgetSpent: 0,
          squadCount: m.squadCount,
          budgetRemaining: m.budgetRemaining,
          pointsPerCr: 0,
        })),
        players: [],
        unownedPlayers: [],
      });
      return;
    }
    const data = await getLeagueStandings(req.params.id);
    const myFlops = data.players
      .filter((p) => p.ownerId === req.user!._id)
      .sort((a, b) => (b.price ?? 0) - (a.price ?? 0))
      .slice(0, 10)
      .sort((a, b) => a.pointsPerCr - b.pointsPerCr);
    res.json({
      ok: true,
      unownedPlayers: data.unownedPlayers.slice(0, 30),
      myFlops,
      standings: data.standings,
    });
  });

  router.get("/leagues/:id/h2h", requireMember(), async (req: AuthedRequest, res) => {
    const teamA = String(req.query.teamA ?? "");
    const teamB = String(req.query.teamB ?? "");
    const c = cols();
    if (!isMatchDataEnabled()) {
      const members = await c.memberships.find({ leagueId: req.params.id }).toArray();
      const season = getSeasonStatus();
      res.json({
        ok: true,
        status: "pending",
        season,
        rulesVersion: 1,
        statsVersion: 0,
        lastIngestedAt: null,
        matchCount: 0,
        standings: members.map((m, i) => ({
          rank: i + 1,
          rankDelta: 0,
          userId: m.userId,
          teamName: m.teamName,
          teamColor: m.teamColor,
          totalPoints: 0,
          lastMatchPoints: 0,
          gapToLeader: 0,
          main11Points: 0,
          totalWickets: 0,
          totalRuns: 0,
          budgetSpent: 0,
          squadCount: m.squadCount,
          budgetRemaining: m.budgetRemaining,
          pointsPerCr: 0,
        })),
        players: [],
        unownedPlayers: [],
      });
      return;
    }
    const data = await getLeagueStandings(req.params.id);
    const a = data.standings.find((t) => t.userId === teamA) ?? data.standings[0] ?? null;
    const b = data.standings.find((t) => t.userId === teamB) ?? data.standings[1] ?? null;
    res.json({
      ok: true,
      teamA: a,
      teamB: b,
      teamAPlayers: a ? data.players.filter((p) => p.ownerId === a.userId).sort((x, y) => y.teamPoints - x.teamPoints) : [],
      teamBPlayers: b ? data.players.filter((p) => p.ownerId === b.userId).sort((x, y) => y.teamPoints - x.teamPoints) : [],
    });
  });

  router.get("/leagues/:id/matches", requireMember(), async (req: AuthedRequest, res) => {
    const c = cols();
    if (!isMatchDataEnabled()) {
      const season = getSeasonStatus();
      res.json({ ok: true, status: "pending", season, matches: [], lastIngestedAt: null });
      return;
    }
    const matches = await c.matches.find({}).sort({ date: -1, _id: -1 }).toArray();
    const data = await getLeagueStandings(req.params.id);
    const enriched = matches.map((m) => {
      const topScorers = data.players
        .map((p) => {
          const pm = p.perMatch.find((x) => x.matchId === m._id);
          return pm ? { playerId: p.playerId, name: p.name, franchise: p.franchise, ownerTeamName: p.ownerTeamName, points: pm.basePoints } : null;
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
        .sort((a, b) => b.points - a.points)
        .slice(0, 3);
      return { ...m, topScorers };
    });
    res.setHeader("Cache-Control", "private, max-age=15, stale-while-revalidate=60");
    const etag = `W/"mt-${req.params.id}-s${data.statsVersion}-${matches.length}"`;
    res.setHeader("ETag", etag);
    if (req.headers["if-none-match"] === etag) {
      res.status(304).end();
      return;
    }
    res.json({ ok: true, matches: enriched, lastIngestedAt: data.lastIngestedAt });
  });

  router.get("/leagues/:id/matches/:matchId", requireMember(), async (req: AuthedRequest, res) => {
    const c = cols();
    const match = await c.matches.findOne({ _id: req.params.matchId });
    if (!match) {
      res.status(404).json({ ok: false, message: "Match not found." });
      return;
    }
    const [stats, comments, data] = await Promise.all([
      c.playerMatchStats.find({ matchId: match._id, isSuperOver: { $ne: true } }).toArray(),
      c.comments.find({ leagueId: req.params.id, matchId: match._id }).sort({ at: 1 }).toArray(),
      getLeagueStandings(req.params.id),
    ]);
    const playerByCric = new Map(data.players.filter((p) => p.cricsheetId).map((p) => [p.cricsheetId!, p]));
    const rows = stats.map((st) => {
      const lp = playerByCric.get(st.cricsheetPlayerId);
      const pm = lp?.perMatch.find((x) => x.matchId === match._id);
      return {
        ...st,
        leaguePlayerId: lp?.playerId ?? null,
        ownerTeamName: lp?.ownerTeamName ?? "Unowned",
        basePoints: pm?.basePoints ?? 0,
      };
    }).sort((a, b) => b.basePoints - a.basePoints);
    res.json({ ok: true, match, rows, comments });
  });

  router.post("/leagues/:id/matches/:matchId/comments", requireMember(), async (req: AuthedRequest, res) => {
    const parsed = commentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, message: "Comment cannot be empty." });
      return;
    }
    const doc = {
      _id: nanoid(12),
      leagueId: req.params.id,
      matchId: req.params.matchId,
      userId: req.user!._id,
      userName: req.user!.name,
      text: sanitizeText(parsed.data.text),
      at: new Date(),
    };
    await cols().comments.insertOne(doc);
    res.status(201).json({ ok: true, comment: doc });
  });

  router.get("/leagues/:id/players/:playerId", requireMember(), async (req: AuthedRequest, res) => {
    const c = cols();
    if (!isMatchDataEnabled()) {
      const members = await c.memberships.find({ leagueId: req.params.id }).toArray();
      const season = getSeasonStatus();
      res.json({
        ok: true,
        status: "pending",
        season,
        rulesVersion: 1,
        statsVersion: 0,
        lastIngestedAt: null,
        matchCount: 0,
        standings: members.map((m, i) => ({
          rank: i + 1,
          rankDelta: 0,
          userId: m.userId,
          teamName: m.teamName,
          teamColor: m.teamColor,
          totalPoints: 0,
          lastMatchPoints: 0,
          gapToLeader: 0,
          main11Points: 0,
          totalWickets: 0,
          totalRuns: 0,
          budgetSpent: 0,
          squadCount: m.squadCount,
          budgetRemaining: m.budgetRemaining,
          pointsPerCr: 0,
        })),
        players: [],
        unownedPlayers: [],
      });
      return;
    }
    const data = await getLeagueStandings(req.params.id);
    const player = data.players.find((p) => p.playerId === req.params.playerId);
    if (!player) {
      res.status(404).json({ ok: false, message: "Player not found." });
      return;
    }
    const rawStats = player.cricsheetId
      ? await cols().playerMatchStats.find({ cricsheetPlayerId: player.cricsheetId, isSuperOver: { $ne: true } }).toArray()
      : [];
    res.json({ ok: true, player, rawStats });
  });

  router.get("/leagues/:id/recap", requireMember(), async (req: AuthedRequest, res) => {
    const c = cols();
    if (!isMatchDataEnabled()) {
      const members = await c.memberships.find({ leagueId: req.params.id }).toArray();
      const season = getSeasonStatus();
      res.json({
        ok: true,
        status: "pending",
        season,
        rulesVersion: 1,
        statsVersion: 0,
        lastIngestedAt: null,
        matchCount: 0,
        standings: members.map((m, i) => ({
          rank: i + 1,
          rankDelta: 0,
          userId: m.userId,
          teamName: m.teamName,
          teamColor: m.teamColor,
          totalPoints: 0,
          lastMatchPoints: 0,
          gapToLeader: 0,
          main11Points: 0,
          totalWickets: 0,
          totalRuns: 0,
          budgetSpent: 0,
          squadCount: m.squadCount,
          budgetRemaining: m.budgetRemaining,
          pointsPerCr: 0,
        })),
        players: [],
        unownedPlayers: [],
      });
      return;
    }
    const data = await getLeagueStandings(req.params.id);
    const champion = data.standings[0] ?? null;
    const mvp = [...data.players].sort((a, b) => b.basePoints - a.basePoints)[0] ?? null;
    const owned = data.players.filter((p) => p.ownerId !== null && (p.price ?? 0) > 0);
    const bestBargain = [...owned].sort((a, b) => b.pointsPerCr - a.pointsPerCr)[0] ?? null;
    const biggestFlop = [...owned].sort((a, b) => (b.price ?? 0) - (a.price ?? 0)).slice(0, 8).sort((a, b) => a.pointsPerCr - b.pointsPerCr)[0] ?? null;
    const biggestSpender = [...data.standings].sort((a, b) => b.budgetSpent - a.budgetSpent)[0] ?? null;
    res.json({
      ok: true,
      champion,
      mvp,
      bestBargain,
      biggestFlop,
      biggestSpender,
      topRegret: data.unownedPlayers.slice(0, 5),
    });
  });

  // --- ADMIN: INGESTION, OVERRIDES, AUDIT, EXPORT ---
  router.get("/leagues/:id/audit", requireMember(), async (req: AuthedRequest, res) => {
    const logs = await cols().auditLogs.find({ leagueId: req.params.id }).sort({ at: -1 }).limit(100).toArray();
    res.json({ ok: true, logs });
  });

  router.get("/leagues/:id/export", requireMember(), async (req: AuthedRequest, res) => {
    const format = req.query.format === "csv" ? "csv" : "json";
    const c = cols();
    if (!isMatchDataEnabled()) {
      const members = await c.memberships.find({ leagueId: req.params.id }).toArray();
      const season = getSeasonStatus();
      res.json({
        ok: true,
        status: "pending",
        season,
        rulesVersion: 1,
        statsVersion: 0,
        lastIngestedAt: null,
        matchCount: 0,
        standings: members.map((m, i) => ({
          rank: i + 1,
          rankDelta: 0,
          userId: m.userId,
          teamName: m.teamName,
          teamColor: m.teamColor,
          totalPoints: 0,
          lastMatchPoints: 0,
          gapToLeader: 0,
          main11Points: 0,
          totalWickets: 0,
          totalRuns: 0,
          budgetSpent: 0,
          squadCount: m.squadCount,
          budgetRemaining: m.budgetRemaining,
          pointsPerCr: 0,
        })),
        players: [],
        unownedPlayers: [],
      });
      return;
    }
    const data = await getLeagueStandings(req.params.id);
    if (format === "csv") {
      const header = "rank,team,points,spent,remaining,squad_count,wickets,runs\n";
      const rows = data.standings
        .map((t) => `${t.rank},"${t.teamName.replace(/"/g, '""')}",${t.totalPoints},${t.budgetSpent},${t.budgetRemaining},${t.squadCount},${t.totalWickets},${t.totalRuns}`)
        .join("\n");
      res.setHeader("Content-Type", "text/csv");
      res.setHeader("Content-Disposition", `attachment; filename="league-${req.params.id}.csv"`);
      res.send(header + rows);
      return;
    }
    res.json({ ok: true, exportedAt: new Date().toISOString(), standings: data.standings, players: data.players });
  });

  router.post("/leagues/:id/overrides", requireAdmin(), async (req: AuthedRequest, res) => {
    const parsed = statOverrideSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, message: "Invalid override payload." });
      return;
    }
    const c = cols();
    const resUpdate = await c.playerMatchStats.updateOne(
      {
        matchId: parsed.data.matchId,
        cricsheetPlayerId: parsed.data.cricsheetPlayerId,
        isSuperOver: { $ne: true },
      },
      {
        $set: {
          overrides: parsed.data.patch,
          overriddenBy: req.user!._id,
          overriddenAt: new Date(),
        },
      }
    );
    if (resUpdate.matchedCount === 0) {
      res.status(404).json({ ok: false, message: "Player stat record not found for that match." });
      return;
    }
    clearStandingsCache(req.params.id);
    await logAudit({
      leagueId: req.params.id,
      actorId: req.user!._id,
      action: "stats.override",
      targetId: `${parsed.data.matchId}:${parsed.data.cricsheetPlayerId}`,
      details: { patch: parsed.data.patch, reason: parsed.data.reason },
    });
    emitToLeague(req.params.id, "leaderboard:updated", { override: true });
    res.json({ ok: true, message: "Stat override applied and leaderboard recalculated." });
  });

  // In-app ingestion sync (disabled behind MATCH_DATA_ENABLED=false)
  router.post("/admin/ingest", requireSession, async (req: AuthedRequest, res) => {
    if (!isMatchDataEnabled()) {
      res.status(503).json({
        ok: false,
        status: "disabled",
        message: "Match data sync is currently turned off (MATCH_DATA_ENABLED=false).",
      });
      return;
    }
    const isAnyAdmin = await cols().memberships.findOne({ userId: req.user!._id, role: "admin" });
    if (!isAnyAdmin) {
      res.status(403).json({ ok: false, message: "Only league admins can trigger Cricsheet sync." });
      return;
    }
    const recent = await cols().ingestionRuns.find({ startedAt: { $gt: new Date(Date.now() - 2 * 60 * 1000) } }).limit(1).next();
    if (recent && recent.status !== "failed") {
      res.status(429).json({ ok: false, message: "Sync ran less than 2 minutes ago. Wait a bit before retrying." });
      return;
    }
    // Kick off in a worker thread so the main event loop & auction timers never block
    const { runIngestionInWorker } = await import("../ingest/workerRunner");
    const run = await runIngestionInWorker({
      trigger: "admin",
      triggeredBy: req.user!._id,
      force: Boolean(req.body?.force),
      onComplete: () => {
        precomputeActiveLeaguesStandings().catch(() => {});
        cols()
          .leagues.find({ status: { $in: ["SEASON", "AUCTION_CLOSED"] } }, { projection: { _id: 1 } })
          .toArray()
          .then((ls) => {
            ls.forEach((l) => emitToLeague(l._id, "leaderboard:updated", { source: "ingest" }));
          })
          .catch(() => {});
      },
    });
    res.json({ ok: true, run });
  });

  router.get("/admin/ingest/runs", requireSession, async (_req, res) => {
    const runs = await cols().ingestionRuns.find({}).sort({ startedAt: -1 }).limit(20).toArray();
    res.json({ ok: true, runs });
  });

  router.get("/admin/ingest/:runId", requireSession, async (req: AuthedRequest, res) => {
    const run = await cols().ingestionRuns.findOne({ _id: req.params.runId });
    if (!run) {
      res.status(404).json({ ok: false, message: "Run not found." });
      return;
    }
    res.json({ ok: true, run });
  });

  // External Cron endpoint (disabled behind MATCH_DATA_ENABLED=false)
  router.post("/cron/ingest", async (req, res) => {
    if (!isMatchDataEnabled()) {
      res.status(503).json({
        ok: false,
        status: "disabled",
        message: "Match data sync is currently turned off (MATCH_DATA_ENABLED=false).",
      });
      return;
    }
    const secret = process.env.CRON_SECRET;
    const auth = req.headers.authorization ?? "";
    if (!secret || auth !== `Bearer ${secret}`) {
      res.status(401).json({ ok: false, message: "Unauthorized cron trigger." });
      return;
    }
    const { runIngestionInWorker } = await import("../ingest/workerRunner");
    const run = await runIngestionInWorker({ trigger: "cron" });
    precomputeActiveLeaguesStandings().catch(() => {});
    res.json({ ok: true, run });
  });

  // --- NOTIFICATIONS ---
  router.get("/notifications", requireSession, async (req: AuthedRequest, res) => {
    const c = cols();
    const [items, prefs] = await Promise.all([
      c.notifications.find({ userId: req.user!._id }).sort({ at: -1 }).limit(50).toArray(),
      c.notificationPrefs.findOne({ _id: req.user!._id }),
    ]);
    res.json({
      ok: true,
      items,
      prefs: prefs ?? {
        _id: req.user!._id,
        auction: true,
        season: true,
        rules: true,
        system: true,
        dailyDigestTime: "21:00",
      },
      vapidPublicKey: process.env.VAPID_PUBLIC_KEY ?? null,
    });
  });

  router.post("/notifications/read", requireSession, async (req: AuthedRequest, res) => {
    const ids = Array.isArray(req.body?.ids) ? (req.body.ids as string[]) : null;
    if (ids && ids.length > 0) {
      await cols().notifications.updateMany({ userId: req.user!._id, _id: { $in: ids } }, { $set: { read: true } });
    } else {
      await cols().notifications.updateMany({ userId: req.user!._id }, { $set: { read: true } });
    }
    res.json({ ok: true });
  });

  router.put("/notifications/prefs", requireSession, async (req: AuthedRequest, res) => {
    await cols().notificationPrefs.updateOne(
      { _id: req.user!._id },
      {
        $set: {
          auction: req.body?.auction !== false,
          season: req.body?.season !== false,
          rules: req.body?.rules !== false,
          system: req.body?.system !== false,
          dailyDigestTime: String(req.body?.dailyDigestTime ?? "21:00"),
        },
      },
      { upsert: true }
    );
    res.json({ ok: true });
  });

  router.post("/notifications/push", requireSession, async (req: AuthedRequest, res) => {
    if (!isPushEnabled()) {
      res.status(503).json({ ok: false, status: "disabled", message: "Web push is disabled in offline mode." });
      return;
    }
    const sub = req.body;
    if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) {
      res.status(400).json({ ok: false, message: "Invalid push subscription." });
      return;
    }
    await cols().pushSubscriptions.updateOne(
      { endpoint: String(sub.endpoint) },
      {
        $set: {
          userId: req.user!._id,
          endpoint: String(sub.endpoint),
          keys: { p256dh: String(sub.keys.p256dh), auth: String(sub.keys.auth) },
          createdAt: new Date(),
        },
        $setOnInsert: { _id: nanoid(12) },
      },
      { upsert: true }
    );
    res.json({ ok: true });
  });

  return router;
}
