import type { Express, RequestHandler } from "express";
import { z } from "zod";
import { storage } from "./storage.js";
import { forOwnersAndManagers, handle } from "./finance-routes.js";
import * as renewals from "./renewals.js";
import { calendarDateSchema, optionalNonNegativeMoneySchema, positiveMoneySchema, rentTermsSchema, type User } from "../shared/schema.js";
import { longDate } from "../shared/renewal.js";
import { unitName } from "../shared/places.js";

const proposeSchema = rentTermsSchema.extend({
  endDate: calendarDateSchema, rentAmount: positiveMoneySchema, depositAmount: optionalNonNegativeMoneySchema,
  extraTerms: z.string().trim().max(5000, "Keep the additional terms under 5,000 characters").default(""),
});
const reasonSchema = z.object({ reason: z.string().trim().min(3, "Give a short reason").max(500) });
const signSchema = z.object({ name: z.string().trim().min(1, "Type your full name").max(200), agree: z.literal(true, { message: "Tick the box to agree" }) });

const notify = (userIds: (string | null | undefined)[], title: string, message: string, relatedId: string, propertyId?: string) =>
  Promise.all(Array.from(new Set(userIds)).map((userId) => userId ? storage.createNotification({ userId, type: "lease", title, message, relatedId, isRead: false }, propertyId ? { propertyId } : undefined) : undefined));
const where = (place: renewals.Placed) => `${unitName(place.unitNumber)}, ${place.property.name}`;
const others = (user: User, place: renewals.Placed) => [place.property.ownerId, place.property.managerId].filter((id) => id !== user.id);

type Result = Awaited<ReturnType<typeof renewals.decide>>;
const tellTenant = ({ renewal, ...place }: Result) => notify([place.lease.tenantId], "Your lease renewal is ready",
  `${where(place)}: ${longDate(renewal.startDate)} to ${longDate(renewal.endDate)}, rent ₦${Number(renewal.rentAmount).toLocaleString("en-NG")}. Open Lease details to read and sign it.`, renewal.id);

export function registerRenewalRoutes(app: Express) {
  const guard = forOwnersAndManagers;
  const withTenants: RequestHandler = (req, res, next) => {
    if (!req.isAuthenticated()) return res.sendStatus(401);
    if (req.user.role === "maintenance_staff") return res.sendStatus(403);
    next();
  };

  app.get("/api/renewals", guard, handle((_req, user) => renewals.listForProperties(user)));
  app.get("/api/my-renewals", withTenants, handle((_req, user) => renewals.listForTenant(user)));
  app.get("/api/renewals/:id", withTenants, handle((req, user) => renewals.getRenewal(user, req.params.id)));

  app.post("/api/leases/:id/renewals", guard, handle(async (req, user) => {
    const input = proposeSchema.parse(req.body);
    const result = await renewals.propose(user, req.params.id, { ...input, depositAmount: input.depositAmount ?? null });
    if (result.renewal.status === "pending") await notify(others(user, result), "Lease renewal to approve", `${result.tenantName}, ${where(result)}`, result.renewal.id, result.property.id);
    else await Promise.all([tellTenant(result), notify(others(user, result), "Lease renewed", `${result.tenantName}, ${where(result)}`, result.renewal.id, result.property.id)]);
    return { id: result.renewal.id, status: result.renewal.status };
  }, 201));
  app.post("/api/renewals/:id/decision", guard, handle(async (req, user) => {
    const { approve, reason } = z.object({ approve: z.boolean(), reason: z.string().trim().max(500).optional() }).parse(req.body);
    const result = await renewals.decide(user, req.params.id, approve, reason || undefined);
    await Promise.all([
      notify(others(user, result), approve ? "Lease renewal approved" : "Lease renewal not approved", `${result.tenantName}, ${where(result)}${!approve && reason ? `: ${reason}` : ""}`, result.renewal.id, result.property.id),
      approve && tellTenant(result),
    ]);
    return { id: result.renewal.id, status: result.renewal.status };
  }));
  app.post("/api/renewals/:id/cancel", guard, handle(async (req, user) => {
    const { reason } = reasonSchema.parse(req.body);
    const result = await renewals.cancel(user, req.params.id, reason);
    await notify([...others(user, result), result.wasApproved ? result.lease.tenantId : null], "Lease renewal cancelled", `${where(result)}: ${reason}`, result.renewal.id, result.property.id);
    return { id: result.renewal.id, status: result.renewal.status };
  }));
  app.post("/api/renewals/:id/sign", withTenants, handle(async (req, user) => {
    const result = await renewals.sign(user, req.params.id, signSchema.parse(req.body).name);
    const people = [result.property.ownerId, result.property.managerId, result.lease.tenantId].filter((id) => id !== user.id);
    await notify(people, result.complete ? "Lease renewal signed by both sides" : `The ${result.party} signed the lease renewal`, where(result), result.renewal.id, result.property.id);
    return { signed: true, complete: result.complete };
  }));
  app.post("/api/leases/:id/not-renewing", guard, handle(async (req, user) => {
    const { ending } = z.object({ ending: z.boolean() }).parse(req.body);
    const place = await renewals.setNotRenewing(user, req.params.id, ending);
    await notify(others(user, place), ending ? "Lease won't be renewed" : "Lease no longer marked as ending", `${place.tenantName}, ${where(place)}`, place.lease.id, place.property.id);
    return { ending };
  }));
}

/** Once a day, tells the manager and landlord which leases end in 90, 60 and 30 days. */
export async function sendRenewalReminders(today?: string) {
  for (const { place, message } of await renewals.claimEnding(today)) {
    await notify([place.property.managerId, place.property.ownerId], "Lease ending soon", message, place.lease.id, place.property.id);
  }
}
