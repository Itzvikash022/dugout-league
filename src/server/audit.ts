import { nanoid } from "nanoid";
import webpush from "web-push";
import { cols } from "../lib/db";
import { logger } from "../lib/logger";
import type { ClientSession } from "mongodb";
import type { NotificationDoc } from "../lib/types";

let vapidInitialized = false;

function ensureVapid(): boolean {
  if (vapidInitialized) return true;
  const pub = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT ?? "mailto:admin@example.com";
  if (!pub || !priv) return false;
  webpush.setVapidDetails(subject, pub, priv);
  vapidInitialized = true;
  return true;
}

export async function logAudit(
  entry: {
    leagueId: string;
    actorId: string;
    action: string;
    targetType?: string;
    targetId?: string;
    details?: Record<string, unknown>;
  },
  session?: ClientSession
): Promise<void> {
  await cols().auditLogs.insertOne(
    {
      _id: nanoid(12),
      ...entry,
      at: new Date(),
    },
    session ? { session } : undefined
  );
}

export async function notifyUsers(
  userIds: string[],
  payload: {
    leagueId?: string;
    category: NotificationDoc["category"];
    title: string;
    body: string;
    link?: string;
  }
): Promise<void> {
  if (userIds.length === 0) return;
  const uniqueIds = [...new Set(userIds)];
  const c = cols();

  const prefsDocs = await c.notificationPrefs.find({ _id: { $in: uniqueIds } }).toArray();
  const prefsMap = new Map(prefsDocs.map((p) => [p._id, p]));

  const allowedIds = uniqueIds.filter((uid) => {
    const p = prefsMap.get(uid);
    if (!p) return true;
    return p[payload.category] !== false;
  });
  if (allowedIds.length === 0) return;

  const now = new Date();
  const docs: NotificationDoc[] = allowedIds.map((userId) => ({
    _id: nanoid(12),
    leagueId: payload.leagueId,
    userId,
    category: payload.category,
    title: payload.title,
    body: payload.body,
    link: payload.link,
    read: false,
    at: now,
  }));

  await c.notifications.insertMany(docs);

  if (ensureVapid()) {
    const subs = await c.pushSubscriptions.find({ userId: { $in: allowedIds } }).toArray();
    for (const sub of subs) {
      webpush
        .sendNotification(
          { endpoint: sub.endpoint, keys: sub.keys },
          JSON.stringify({ title: payload.title, body: payload.body, url: payload.link ?? "/" })
        )
        .catch((err) => {
          if (err?.statusCode === 410 || err?.statusCode === 404) {
            c.pushSubscriptions.deleteOne({ _id: sub._id }).catch(() => {});
          } else {
            logger.warn({ err, userId: sub.userId }, "Web push failed");
          }
        });
    }
  }
}

export async function notifyLeague(
  leagueId: string,
  payload: Omit<Parameters<typeof notifyUsers>[1], "leagueId">,
  excludeUserId?: string
): Promise<void> {
  const members = await cols().memberships.find({ leagueId }).toArray();
  const userIds = members.map((m) => m.userId).filter((uid) => uid !== excludeUserId);
  await notifyUsers(userIds, { ...payload, leagueId });
}
