import crypto from "crypto";
import { nanoid } from "nanoid";
import nodemailer from "nodemailer";
import { parse as parseCookie } from "cookie";
import type { Request, Response, NextFunction } from "express";
import { cols } from "../lib/db";
import { logger } from "../lib/logger";
import { LruCache } from "../lib/lru";
import type { UserDoc, MembershipDoc } from "../lib/types";

const SESSION_USER_CACHE_TTL_MS = 60 * 1000; // 60 seconds
const sessionUserCache = new LruCache<string, UserDoc>(500, SESSION_USER_CACHE_TTL_MS);

export function invalidateUserCache(userId: string): void {
  sessionUserCache.deleteWhere((_tokenHash, user) => user._id === userId);
}

export function clearSessionUserCache(): void {
  sessionUserCache.clear();
}

export const SESSION_COOKIE_NAME = "ipl_session";
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days
const MAGIC_LINK_TTL_MS = 1000 * 60 * 15; // 15 min

const AVATAR_COLORS = ["#FF4D4D", "#38BDF8", "#FBBF24", "#22C55E", "#A78BFA", "#FB7185", "#2DD4BF", "#F97316"];
const AVATAR_EMOJIS = ["🏏", "🔥", "⚡", "👑", "🦁", "🐅", "🦅", "🚀"];

export function hashToken(raw: string): string {
  const secret = process.env.AUTH_SECRET ?? "dev-insecure-secret-change-me";
  return crypto.createHash("sha256").update(`${raw}:${secret}`).digest("hex");
}

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

export function hashPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(pin, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPin(pin: string, stored: string): boolean {
  const parts = stored.split(":");
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, "hex");
  const derived = crypto.scryptSync(pin, salt, keyBuf.length);
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export async function createUserWithPin(input: {
  name: string;
  username: string;
  pin: string;
}): Promise<{ user?: UserDoc; error?: string }> {
  const username = normalizeUsername(input.username);
  const c = cols();
  const existing = await c.users.findOne({ username });
  if (existing) {
    return { error: "Username is already taken. Choose another or sign in." };
  }
  const now = new Date();
  const displayName = input.name.trim().slice(0, 40);
  const idx = Math.abs(displayName.charCodeAt(0) + username.length);
  const user: UserDoc = {
    _id: nanoid(12),
    email: `${username}@dugout.local`,
    username,
    pinHash: hashPin(input.pin),
    name: displayName,
    avatarColor: AVATAR_COLORS[idx % AVATAR_COLORS.length],
    avatarEmoji: AVATAR_EMOJIS[idx % AVATAR_EMOJIS.length],
    createdAt: now,
    updatedAt: now,
  };
  await c.users.insertOne(user);
  return { user };
}

export async function authenticateUserWithPin(
  username: string,
  pin: string
): Promise<{ user?: UserDoc; error?: string }> {
  const normalized = normalizeUsername(username);
  const user = await cols().users.findOne({ username: normalized });
  if (!user || !user.pinHash) {
    return { error: "Invalid username or PIN code." };
  }
  if (!verifyPin(pin, user.pinHash)) {
    return { error: "Invalid username or PIN code." };
  }
  return { user };
}

export async function createOrGetUserByEmail(email: string, name?: string, googleId?: string): Promise<UserDoc> {
  const normalized = email.trim().toLowerCase();
  const c = cols();
  const existing = await c.users.findOne({ email: normalized });
  if (existing) {
    if (googleId && !existing.googleId) {
      await c.users.updateOne({ _id: existing._id }, { $set: { googleId, updatedAt: new Date() } });
      existing.googleId = googleId;
    }
    return existing;
  }
  const now = new Date();
  const displayName = name?.trim() || normalized.split("@")[0].slice(0, 32);
  const idx = Math.abs(displayName.charCodeAt(0) + normalized.length);
  const user: UserDoc = {
    _id: nanoid(12),
    email: normalized,
    name: displayName,
    avatarColor: AVATAR_COLORS[idx % AVATAR_COLORS.length],
    avatarEmoji: AVATAR_EMOJIS[idx % AVATAR_EMOJIS.length],
    googleId,
    createdAt: now,
    updatedAt: now,
  };
  await c.users.insertOne(user);
  return user;
}

export async function createSession(userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await cols().sessions.insertOne({
    _id: nanoid(12),
    tokenHash,
    userId,
    expiresAt,
    createdAt: new Date(),
  });
  return { token, expiresAt };
}

export async function getUserFromToken(rawToken?: string | null): Promise<UserDoc | null> {
  if (!rawToken) return null;
  const tokenHash = hashToken(rawToken);
  const cached = sessionUserCache.get(tokenHash);
  if (cached) return cached;
  const session = await cols().sessions.findOne(
    {
      tokenHash,
      expiresAt: { $gt: new Date() },
    },
    { projection: { userId: 1 } }
  );
  if (!session) return null;
  const user = await cols().users.findOne({ _id: session.userId });
  if (user) sessionUserCache.set(tokenHash, user);
  return user;
}

export function normalizeIdentifier(raw: string): string {
  return raw.trim().toLowerCase();
}

export async function findUserByIdentifier(raw: string): Promise<UserDoc | null> {
  const id = normalizeIdentifier(raw);
  if (!id) return null;
  return cols().users.findOne({
    $or: [{ identifier: id }, { email: id }, { username: id }],
  });
}

export async function createUserByIdentifier(rawIdentifier: string, rawDisplayName: string): Promise<UserDoc> {
  const identifier = normalizeIdentifier(rawIdentifier);
  const displayName = rawDisplayName.trim().slice(0, 24);
  const now = new Date();
  const isEmail = identifier.includes("@");
  const idx = Math.abs((displayName.charCodeAt(0) || 65) + identifier.length);
  const user: UserDoc = {
    _id: nanoid(12),
    identifier,
    email: isEmail ? identifier : `${identifier.replace(/[^a-z0-9._-]/g, "_")}@dugout.local`,
    username: isEmail ? undefined : identifier,
    name: displayName,
    avatarColor: AVATAR_COLORS[idx % AVATAR_COLORS.length],
    avatarEmoji: AVATAR_EMOJIS[idx % AVATAR_EMOJIS.length],
    createdAt: now,
    updatedAt: now,
  };
  await cols().users.insertOne(user);
  return user;
}

export async function deleteAllUserSessions(userId: string): Promise<number> {
  invalidateUserCache(userId);
  const res = await cols().sessions.deleteMany({ userId });
  return res.deletedCount;
}

export async function deleteSession(rawToken?: string | null): Promise<void> {
  if (!rawToken) return;
  const tokenHash = hashToken(rawToken);
  sessionUserCache.delete(tokenHash);
  await cols().sessions.deleteOne({ tokenHash });
}

export function setSessionCookie(res: Response, token: string, expiresAt: Date): void {
  const isProd = process.env.NODE_ENV === "production";
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isProd && (process.env.AUTH_URL?.startsWith("https://") ?? false),
    expires: expiresAt,
    path: "/",
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, { path: "/" });
}

export function extractTokenFromCookieHeader(cookieHeader?: string): string | null {
  if (!cookieHeader) return null;
  const parsed = parseCookie(cookieHeader);
  return parsed[SESSION_COOKIE_NAME] ?? null;
}

export async function issueMagicLink(email: string, name?: string): Promise<{ devVerifyUrl?: string }> {
  const normalized = email.trim().toLowerCase();
  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + MAGIC_LINK_TTL_MS);

  await cols().verificationTokens.insertOne({
    _id: nanoid(12),
    identifier: normalized,
    tokenHash,
    expiresAt,
    createdAt: new Date(),
  });

  const baseUrl = process.env.AUTH_URL ?? "http://localhost:3000";
  const nameParam = name ? `&name=${encodeURIComponent(name)}` : "";
  const verifyUrl = `${baseUrl}/api/auth/verify?token=${rawToken}${nameParam}`;

  if (process.env.EMAIL_SERVER) {
    try {
      const transporter = nodemailer.createTransport(process.env.EMAIL_SERVER);
      await transporter.sendMail({
        from: process.env.EMAIL_FROM ?? "noreply@dugoutleague.local",
        to: normalized,
        subject: "Sign in to Dugout League",
        text: `Click this link to sign in (expires in 15 minutes): ${verifyUrl}`,
        html: `<p>Click the button below to sign in to <strong>Dugout League</strong>. This link expires in 15 minutes.</p><p><a href="${verifyUrl}">Sign in</a></p>`,
      });
      return {};
    } catch (err) {
      logger.error({ err }, "Failed to send magic link email");
      throw new Error("Could not send sign-in email. Check EMAIL_SERVER configuration.");
    }
  }

  logger.info({ email: normalized, verifyUrl }, "DEV magic link issued (EMAIL_SERVER not configured)");
  return { devVerifyUrl: process.env.NODE_ENV === "production" ? undefined : verifyUrl };
}

export async function consumeMagicLink(rawToken: string, name?: string): Promise<UserDoc | null> {
  const tokenHash = hashToken(rawToken);
  const doc = await cols().verificationTokens.findOneAndDelete({
    tokenHash,
    expiresAt: { $gt: new Date() },
  });
  if (!doc) return null;
  return createOrGetUserByEmail(doc.identifier, name);
}

// Express auth middleware
export interface AuthedRequest extends Request<Record<string, string>> {
  user?: UserDoc;
  membership?: MembershipDoc;
}

export async function attachUser(req: AuthedRequest, _res: Response, next: NextFunction): Promise<void> {
  try {
    const token = req.cookies?.[SESSION_COOKIE_NAME] ?? extractTokenFromCookieHeader(req.headers.cookie);
    if (token) {
      const user = await getUserFromToken(token);
      if (user) req.user = user;
    }
    next();
  } catch (err) {
    next(err);
  }
}

export function requireSession(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ ok: false, code: "UNAUTHENTICATED", message: "Sign in required." });
    return;
  }
  next();
}

export function requireMember(leagueIdParam = "id") {
  return async (req: AuthedRequest, res: Response, next: NextFunction): Promise<void> => {
    if (!req.user) {
      res.status(401).json({ ok: false, code: "UNAUTHENTICATED", message: "Sign in required." });
      return;
    }
    const leagueId = req.params[leagueIdParam];
    if (!leagueId) {
      res.status(400).json({ ok: false, code: "BAD_REQUEST", message: "Missing league ID." });
      return;
    }
    const membership = await cols().memberships.findOne({ leagueId, userId: req.user._id });
    if (!membership) {
      res.status(403).json({ ok: false, code: "FORBIDDEN", message: "You are not a member of this league." });
      return;
    }
    req.membership = membership;
    next();
  };
}

export function requireAdmin(leagueIdParam = "id") {
  const memberCheck = requireMember(leagueIdParam);
  return async (req: AuthedRequest, res: Response, next: NextFunction): Promise<void> => {
    await memberCheck(req, res, () => {
      if (req.membership?.role !== "admin") {
        res.status(403).json({ ok: false, code: "FORBIDDEN", message: "Admin access required." });
        return;
      }
      next();
    });
  };
}

export function isSuperAdmin(user?: UserDoc | null): boolean {
  if (!user?.username) return false;
  const raw = process.env.SUPER_ADMIN_USERNAMES ?? "";
  const allowed = raw
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return allowed.includes(user.username.toLowerCase());
}

export function requireSuperAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ ok: false, code: "UNAUTHENTICATED", message: "Sign in required." });
    return;
  }
  if (!isSuperAdmin(req.user)) {
    res.status(403).json({ ok: false, code: "FORBIDDEN", message: "Super admin access required." });
    return;
  }
  next();
}

// Lightweight in-memory rate limiter per key
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || now >= bucket.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= maxRequests) return false;
  bucket.count += 1;
  return true;
}
