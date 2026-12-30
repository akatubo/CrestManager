import { sendNotification } from "web-push";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "./db.js";
import { pushSubscriptions } from "../shared/schema.js";

const MAX_DEVICES = 10;

/** Phone notifications are off until all three values are set. */
function vapid() {
  const { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey } = process.env;
  const subject = process.env.VAPID_SUBJECT || process.env.APP_URL;
  return publicKey && privateKey && subject ? { publicKey, privateKey, subject } : null;
}

export const pushPublicKey = () => vapid()?.publicKey ?? null;

/**
 * Browsers hand us the address to send to, so only the real push services are
 * accepted. Otherwise anyone could make this server call an address they chose.
 */
export function isPushService(endpoint: string): boolean {
  try {
    const url = new URL(endpoint);
    return url.protocol === "https:" && !url.port && !url.username && !url.password
      && /^(fcm\.googleapis\.com|([a-z0-9-]+\.)+push\.apple\.com|([a-z0-9-]+\.)+notify\.windows\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com)$/.test(url.hostname);
  } catch {
    return false;
  }
}

/** A device belongs to whoever signed in on it last. */
export async function saveSubscription(userId: string, input: { endpoint: string; keys: { p256dh: string; auth: string } }) {
  const values = { userId, p256dh: input.keys.p256dh, auth: input.keys.auth };
  await db.insert(pushSubscriptions).values({ endpoint: input.endpoint, ...values })
    .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: values });
  const devices = await db.select({ endpoint: pushSubscriptions.endpoint }).from(pushSubscriptions)
    .where(eq(pushSubscriptions.userId, userId)).orderBy(desc(pushSubscriptions.createdAt));
  const extra = devices.map((row) => row.endpoint).filter((endpoint) => endpoint !== input.endpoint).slice(MAX_DEVICES - 1);
  if (extra.length) await db.delete(pushSubscriptions).where(inArray(pushSubscriptions.endpoint, extra));
}

export async function removeSubscription(userId: string, endpoint: string) {
  await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.endpoint, endpoint), eq(pushSubscriptions.userId, userId)));
}

/**
 * Alert this person's devices. Only the title is sent: it shows on a locked
 * screen, so names, amounts and addresses stay in the app. Never throws, since
 * the notification itself is already saved.
 */
export async function pushToUser(userId: string, notification: { id: string; title: string }): Promise<void> {
  const vapidDetails = vapid();
  if (!vapidDetails) return;
  try {
    const devices = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
    const payload = JSON.stringify({ id: notification.id, title: notification.title });
    await Promise.all(devices.map(async (device) => {
      try {
        await sendNotification(
          { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
          payload,
          { vapidDetails, TTL: 24 * 60 * 60, timeout: 4000 },
        );
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        // The app was removed or notifications were turned off on that device.
        if (status === 404 || status === 410) await removeSubscription(userId, device.endpoint);
        else console.error("Phone notification failed:", status ?? (error as Error).message);
      }
    }));
  } catch (error) {
    console.error("Phone notifications failed:", (error as Error).message);
  }
}
