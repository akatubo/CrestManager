import type { Express, Request, RequestHandler } from "express";
import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { isPushService, pushPublicKey, removeSubscription, saveSubscription } from "./push.js";
import { sendRentReminders } from "./reminders.js";
import { sendHotelReminders } from "./hotel-routes.js";
import { sendRenewalReminders } from "./renewal-routes.js";
import * as applications from "./applications.js";
import { startRenewals } from "./renewals.js";

const endpointSchema = z.string().max(1000).refine(isPushService, "This browser's notification service isn't supported");
const subscriptionSchema = z.object({
  endpoint: endpointSchema,
  keys: z.object({
    p256dh: z.string().regex(/^[A-Za-z0-9_-]{80,100}=*$/),
    auth: z.string().regex(/^[A-Za-z0-9_-]{20,30}=*$/),
  }),
});

const signedIn: RequestHandler = (req, res, next) => (req.isAuthenticated() ? next() : res.sendStatus(401));
const digest = (value: string) => createHash("sha256").update(value).digest();

/** Vercel Cron sends CRON_SECRET as a bearer token. */
export const isCronCall = (req: Request) => {
  const secret = process.env.CRON_SECRET;
  return !!secret && timingSafeEqual(digest(req.get("authorization") ?? ""), digest(`Bearer ${secret}`));
};

/** Routes for the installed app: phone notifications and the daily rent reminders. */
export function registerAppRoutes(app: Express) {
  app.get("/api/push/key", signedIn, (_req, res) => {
    res.json({ publicKey: pushPublicKey() });
  });

  app.post("/api/push/subscriptions", signedIn, async (req, res, next) => {
    try {
      const parsed = subscriptionSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.issues });
      await saveSubscription(req.user!.id, parsed.data);
      res.sendStatus(204);
    } catch (error) {
      next(error);
    }
  });

  app.delete("/api/push/subscriptions", signedIn, async (req, res, next) => {
    try {
      const parsed = z.object({ endpoint: z.string().max(1000) }).safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.issues });
      await removeSubscription(req.user!.id, parsed.data.endpoint);
      res.sendStatus(204);
    } catch (error) {
      next(error);
    }
  });

  // Called once a day by Vercel Cron.
  app.get("/api/cron/rent-reminders", async (req, res, next) => {
    try {
      if (!isCronCall(req)) return res.sendStatus(401);
      await startRenewals();
      const result = await sendRentReminders();
      await sendRenewalReminders();
      await sendHotelReminders();
      await applications.dailyRound();
      res.json(result);
    } catch (error) {
      next(error);
    }
  });
}
