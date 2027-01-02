import type { Request, RequestHandler, Response } from "express";
import { eq } from "drizzle-orm";
import { db } from "./db.js";
import { activityLog, bookingMoney, bookings, calendarFeeds, expenses, hotelPayouts, leaseRenewals, leases, maintenanceRequests, payments, properties, rentInstalments, tenantApplications, units } from "../shared/schema.js";
import type { Permission, Report } from "../shared/team.js";
import { loadStaff } from "./team.js";
import { asStaff } from "./team-context.js";
import { unitName } from "../shared/places.js";

/** Finds the property a record belongs to. */
const PLACES = {
  property: async (id: string) => (await db.select({ id: properties.id }).from(properties).where(eq(properties.id, id)))[0]?.id,
  unit: async (id: string) => (await db.select({ id: units.propertyId }).from(units).where(eq(units.id, id)))[0]?.id,
  lease: async (id: string) => (await db.select({ id: leases.propertyId }).from(leases).where(eq(leases.id, id)))[0]?.id,
  expense: async (id: string) => (await db.select({ id: expenses.propertyId }).from(expenses).where(eq(expenses.id, id)))[0]?.id,
  repair: async (id: string) => (await db.select({ id: maintenanceRequests.propertyId }).from(maintenanceRequests).where(eq(maintenanceRequests.id, id)))[0]?.id,
  payment: async (id: string) => (await db.select({ id: units.propertyId }).from(payments).innerJoin(units, eq(units.id, payments.unitId)).where(eq(payments.id, id)))[0]?.id,
  instalment: async (id: string) => (await db.select({ id: leases.propertyId }).from(rentInstalments).innerJoin(leases, eq(leases.id, rentInstalments.leaseId)).where(eq(rentInstalments.id, id)))[0]?.id,
  renewal: async (id: string) => (await db.select({ id: leases.propertyId }).from(leaseRenewals).innerJoin(leases, eq(leases.id, leaseRenewals.leaseId)).where(eq(leaseRenewals.id, id)))[0]?.id,
  application: async (id: string) => (await db.select({ id: tenantApplications.propertyId }).from(tenantApplications).where(eq(tenantApplications.id, id)))[0]?.id,
  payout: async (id: string) => (await db.select({ id: hotelPayouts.propertyId }).from(hotelPayouts).where(eq(hotelPayouts.id, id)))[0]?.id,
  booking: async (id: string) => (await db.select({ id: bookings.propertyId }).from(bookings).where(eq(bookings.id, id)))[0]?.id,
  money: async (id: string) => (await db.select({ id: bookings.propertyId }).from(bookingMoney).innerJoin(bookings, eq(bookings.id, bookingMoney.bookingId)).where(eq(bookingMoney.id, id)))[0]?.id,
  feed: async (id: string) => (await db.select({ id: units.propertyId }).from(calendarFeeds).innerJoin(units, eq(units.id, calendarFeeds.unitId)).where(eq(calendarFeeds.id, id)))[0]?.id,
};
type Place = keyof typeof PLACES;

type Rule = {
  /** self: runs as the staff member, about their own account. owner: never for staff. any: every staff member. */
  need: "self" | "owner" | "any" | { can?: Permission[]; sees?: Report[] };
  /** Shown in the activity log. */
  log?: string;
  /** Leave out what was sent. The log can't be changed, and these details have to be deleted in time. */
  quiet?: boolean;
  /** Records named in the body, which must also be on a property they look after. */
  body?: Record<string, Place>;
  /** At least one of the body's records must be given. */
  required?: string;
};

const can = (...list: Permission[]) => ({ can: list });
const sees = (...list: Report[]) => ({ sees: list });
const MONEY: Permission[] = ["record_money", "confirm_money"];

/**
 * Every address staff may use, and what they need for it. Anything missing is
 * refused. A name after a colon says what kind of record it is, so its
 * property can be checked; other parts are written as :_.
 */
export const RULES: Record<string, Rule> = {
  // Their own account
  "POST /api/logout": { need: "self" },
  "GET /api/user": { need: "self" }, "PATCH /api/user": { need: "self" }, "PATCH /api/user/password": { need: "self" },
  "GET /api/two-factor": { need: "self" }, "POST /api/two-factor/setup": { need: "self" }, "POST /api/two-factor/confirm": { need: "self" }, "POST /api/two-factor/off": { need: "self" },
  "POST /api/login": { need: "self" }, "POST /api/register": { need: "self" }, "POST /api/forgot-password": { need: "self" }, "POST /api/reset-password": { need: "self" },
  "GET /api/messages": { need: "self" }, "POST /api/messages": { need: "self" }, "PATCH /api/messages/:_/read": { need: "self" }, "GET /api/contacts": { need: "self" },
  "GET /api/notifications": { need: "self" }, "PATCH /api/notifications/:_/read": { need: "self" },
  "GET /api/push/key": { need: "self" }, "POST /api/push/subscriptions": { need: "self" }, "DELETE /api/push/subscriptions": { need: "self" },
  "POST /api/upload": { need: "self" },
  // Not tied to a signed-in person
  "GET /api/health": { need: "self" }, "GET /api/calendar/:_": { need: "self" }, "GET /api/cron/rent-reminders": { need: "self" }, "GET /api/cron/calendars": { need: "self" },

  // Properties, units, tenants and leases
  "GET /api/properties": { need: "any" }, "GET /api/properties/:property": { need: "any" }, "GET /api/properties/:property/units": { need: "any" },
  "GET /api/properties/:property/contact": { need: "any" }, "GET /api/properties/:property/owner": { need: can("message_landlords") },
  "POST /api/properties": { need: "owner", log: "Added a property" },
  "PATCH /api/properties/:property": { need: "owner", log: "Changed a property's details" },
  "POST /api/properties/:property/units": { need: can("units"), log: "Added a unit" },
  "PATCH /api/units/:unit": { need: can("units"), log: "Changed a unit" },
  "GET /api/tenants": { need: "any" }, "GET /api/leases": { need: "any" }, "GET /api/leases/:lease": { need: "any" },
  "POST /api/leases": { need: can("leases"), log: "Added a lease", body: { propertyId: "property", unitId: "unit" }, required: "Choose a unit" },
  "PATCH /api/leases/:lease": { need: can("leases"), log: "Changed a lease" },
  "GET /api/renewals": { need: "any" }, "GET /api/renewals/:renewal": { need: "any" }, "GET /api/my-renewals": { need: "owner" },
  "POST /api/leases/:lease/renewals": { need: can("leases"), log: "Prepared a lease renewal" },
  "POST /api/renewals/:renewal/cancel": { need: can("leases"), log: "Cancelled a lease renewal" },
  "POST /api/renewals/:renewal/decision": { need: "owner", log: "Decided a lease renewal" },
  "POST /api/renewals/:renewal/sign": { need: "owner", log: "Signed a lease renewal" },
  "POST /api/leases/:lease/not-renewing": { need: can("leases"), log: "Changed whether a lease will be renewed" },

  // Checking possible tenants. Identity documents and the decision stay with the owner.
  "GET /api/applications": { need: can("leases") }, "GET /api/applications/:application": { need: can("leases") }, "GET /api/applications/:application/files/:_": { need: can("leases") },
  "POST /api/applications": { need: can("leases"), log: "Invited a possible tenant", quiet: true, body: { unitId: "unit" }, required: "Choose a unit" },
  "POST /api/applications/:application/link": { need: can("leases"), log: "Sent an applicant their link again", quiet: true },
  "POST /api/applications/:application/checks": { need: can("leases"), log: "Recorded an applicant check", quiet: true },
  "POST /api/applications/:application/cancel": { need: can("leases"), log: "Cancelled an application", quiet: true },
  "POST /api/applications/:application/more": { need: "owner", log: "Asked an applicant for more", quiet: true },
  "POST /api/applications/:application/approve": { need: "owner", log: "Approved an applicant", quiet: true },
  "POST /api/applications/:application/reject": { need: "owner", log: "Turned down an applicant", quiet: true },
  "POST /api/applications/:application/reopen": { need: "owner", log: "Looked at an application again", quiet: true },
  // The applicant's own form. Their link is what lets them in, not an account.
  "GET /api/apply": { need: "self" }, "PUT /api/apply": { need: "self" }, "POST /api/apply/consent": { need: "self" }, "POST /api/apply/files": { need: "self" }, "DELETE /api/apply/files/:_": { need: "self" },
  "POST /api/apply/identity": { need: "self" }, "POST /api/apply/submit": { need: "self" }, "POST /api/apply/withdraw": { need: "self" }, "POST /api/apply/review": { need: "self" },
  "POST /api/didit/webhook": { need: "self" },

  // Repairs
  "GET /api/maintenance": { need: { can: ["maintenance"], sees: ["maintenance"] } },
  "POST /api/maintenance": { need: can("maintenance"), log: "Added a repair" },
  "PATCH /api/maintenance/:repair": { need: can("maintenance"), log: "Changed a repair" },
  "POST /api/maintenance/:repair/check-cost": { need: can("confirm_money"), log: "Checked a repair estimate" },
  "POST /api/maintenance/:repair/approve-cost": { need: "owner", log: "Approved a repair cost" },
  "GET /api/properties/:property/maintenance-staff": { need: can("maintenance") },
  "POST /api/properties/:property/maintenance-staff": { need: can("maintenance"), log: "Added maintenance staff to a property" },

  // Rent and expenses
  "GET /api/payments": { need: { can: MONEY, sees: ["rent"] } }, "GET /api/rent-schedule": { need: { can: MONEY, sees: ["rent"] } },
  "POST /api/payments": { need: can("record_money"), log: "Recorded a rent payment", body: { unitId: "unit", instalmentId: "instalment" }, required: "Choose a tenant with a unit" },
  "PATCH /api/payments/:payment": { need: can("confirm_money"), log: "Checked a rent payment" },
  "POST /api/payments/:payment/reverse": { need: can("confirm_money"), log: "Reversed a rent payment" },
  "GET /api/expenses": { need: { can: MONEY, sees: ["income"] } },
  "POST /api/expenses": { need: can("record_money"), log: "Recorded an expense", body: { propertyId: "property", unitId: "unit", maintenanceRequestId: "repair" }, required: "Choose a property" },
  "PATCH /api/expenses/:expense": { need: can("record_money"), log: "Changed an expense", body: { unitId: "unit", maintenanceRequestId: "repair" } },
  "POST /api/expenses/:expense/check": { need: can("confirm_money"), log: "Checked an expense" },
  "POST /api/expenses/:expense/void": { need: can(...MONEY), log: "Cancelled an expense" },
  "POST /api/expenses/:expense/decision": { need: "owner", log: "Decided an expense" },
  "GET /api/checks": { need: can(...MONEY) },
  "GET /api/financial-summary": { need: sees("rent", "income", "occupancy") }, "GET /api/dashboard/stats": { need: "any" },

  // Landlords: terms, fees and settling up stay with the owner
  "GET /api/counterparties": { need: sees("landlords") }, "GET /api/balances": { need: sees("landlords") }, "GET /api/statement": { need: sees("landlords") },
  "GET /api/agreements": { need: "owner" }, "POST /api/agreements": { need: "owner", log: "Proposed management terms" }, "POST /api/agreements/:_/decision": { need: "owner", log: "Decided management terms" },
  "GET /api/settlements": { need: "owner" }, "POST /api/settlements": { need: "owner", log: "Recorded a payment with a landlord" }, "POST /api/settlements/:_/decision": { need: "owner", log: "Decided a payment with a landlord" },
  "GET /api/fee-invoices": { need: "owner" }, "GET /api/fee-invoices/:_": { need: "owner" }, "POST /api/fee-invoices": { need: "owner", log: "Issued a fee invoice" },

  // Shortlets
  "GET /api/shortlets/calendar": { need: { can: ["shortlets"], sees: ["shortlets"] } }, "GET /api/shortlets/reports": { need: sees("shortlets") },
  "GET /api/shortlets/bookings/:booking": { need: { can: ["shortlets", ...MONEY], sees: ["shortlets"] } },
  "POST /api/shortlets/bookings": { need: can("shortlets"), log: "Added a shortlet booking", body: { unitId: "unit" }, required: "Choose a unit" },
  "PATCH /api/shortlets/bookings/:booking": { need: can("shortlets"), log: "Changed a shortlet booking" },
  "POST /api/shortlets/bookings/:booking/status": { need: can("shortlets"), log: "Moved a shortlet booking on" },
  "POST /api/shortlets/bookings/:booking/money": { need: can("record_money"), log: "Recorded shortlet money" },
  "POST /api/shortlets/money/:money/check": { need: can("confirm_money"), log: "Checked shortlet money" },
  "POST /api/shortlets/money/:money/decision": { need: can(...MONEY), log: "Withdrew or decided a shortlet request" },
  "POST /api/shortlets/money/:money/reverse": { need: can("confirm_money"), log: "Reversed shortlet money" },
  "GET /api/shortlets/units/:unit/settings": { need: { can: ["shortlets"], sees: ["shortlets"] } },
  "PUT /api/shortlets/units/:unit/settings": { need: can("shortlets"), log: "Changed a shortlet unit's settings" },
  "POST /api/shortlets/units/:unit/ready": { need: can("shortlets"), log: "Marked a unit as clean" },
  "POST /api/shortlets/units/:unit/feeds": { need: can("shortlets"), log: "Linked a booking calendar" },
  "DELETE /api/shortlets/feeds/:feed": { need: can("shortlets"), log: "Removed a booking calendar" },
  "POST /api/shortlets/sync": { need: { can: ["shortlets"], sees: ["shortlets"] } },

  // Hotels
  "GET /api/hotels": { need: { can: ["hotels"], sees: ["hotels"] } }, "GET /api/hotels/:property": { need: { can: ["hotels"], sees: ["hotels"] } },
  "GET /api/hotels/:property/report": { need: sees("hotels") }, "GET /api/hotels/:property/reported": { need: can("confirm_money") },
  "PUT /api/hotels/:property/days/:_": { need: can("hotels"), log: "Saved hotel figures" },
  "DELETE /api/hotels/:property/days/:_": { need: can("hotels"), log: "Removed hotel figures" },
  "PUT /api/hotels/:property/codes": { need: can("hotels"), log: "Changed hotel codes" },
  "POST /api/hotels/:property/payouts": { need: can("confirm_money"), log: "Recorded a hotel payout" },
  "POST /api/hotels/payouts/:payout/reverse": { need: can("confirm_money"), log: "Reversed a hotel payout" },

  // Identity documents
  "POST /api/kyc/submit": { need: "owner" }, "GET /api/kyc/pending": { need: "owner" }, "GET /api/kyc/:_/document": { need: "owner" },
  "POST /api/kyc/:_/review": { need: "owner", log: "Reviewed someone's identity" },

  // The team itself
  "GET /api/team": { need: can("assign") },
  "POST /api/team/assignments": { need: can("assign"), log: "Changed who looks after a property", body: { propertyId: "property" }, required: "Choose a property" },
  "PUT /api/team/properties/:property/lead": { need: can("assign"), log: "Changed who is responsible for a property" },
  "POST /api/team/members": { need: "owner", log: "Added a team member" }, "PATCH /api/team/members/:_": { need: "owner", log: "Changed a team member's access" },
  "PUT /api/team/members/:_/assignments": { need: "owner", log: "Changed what a team member looks after" },
  "POST /api/team/portfolios": { need: "owner", log: "Added a portfolio" }, "PUT /api/team/portfolios/:_": { need: "owner", log: "Changed a portfolio" }, "DELETE /api/team/portfolios/:_": { need: "owner", log: "Deleted a portfolio" },
  "PATCH /api/team/settings": { need: "owner", log: "Changed alert settings" }, "POST /api/team/handover": { need: "owner", log: "Handed over properties" },
  "GET /api/team/workload": { need: "owner" }, "GET /api/team/activity": { need: "owner" },
};

const compiled = Object.entries(RULES).map(([key, rule]) => {
  const [method, path] = key.split(" ");
  const names = Array.from(path.matchAll(/:(\w+)/g), ([, name]) => name);
  // Written-out parts win over named ones, so /payouts/ is never read as a hotel.
  return { method, rule, names, loose: names.length, pattern: new RegExp(`^${path.replace(/:\w+/g, "([^/]+)")}/?$`, "i") };
}).sort((a, b) => a.loose - b.loose);

/** The rule for an address, and the records named in it. */
export function ruleFor(method: string, path: string) {
  // Express answers HEAD with the GET route.
  const verb = method === "HEAD" ? "GET" : method;
  for (const { method: wanted, pattern, names, rule } of compiled) {
    const found = wanted === verb && pattern.exec(path);
    if (!found) continue;
    let ids: string[];
    try { ids = found.slice(1).map(decodeURIComponent); } catch { return; }
    return { rule, records: names.flatMap((name, i) => (name in PLACES ? [{ place: name as Place, id: ids[i] }] : [])) };
  }
}

const naira = (value: unknown) => `₦${Number(value).toLocaleString("en-NG", { maximumFractionDigits: 2 })}`;
const words = (value: unknown) => String(value).replaceAll("_", " ").slice(0, 200);

/** A short note of what was sent. Only these fields, so nothing private is copied into the log. */
function describe(sent: Record<string, unknown>, result: unknown) {
  const { role, confirmLimit, amount, paidAmount, revenue, stay, deposit, keep, estimatedCost, rentAmount, name, title, unitNumber, type, action, status, approve, confirm, assigned, reason } = sent;
  // An answer to something already recorded says what it was, from the record itself.
  const found = (result ?? {}) as { amount?: unknown; description?: unknown };
  const description = sent.description ?? (typeof approve === "boolean" ? found.description : undefined);
  const parts: string[] = [];
  // Team changes say who they were about.
  const about = (result as { about?: unknown } | null)?.about;
  if (typeof about === "string") parts.push(words(about));
  const money = { "": paidAmount ?? amount ?? (typeof approve === "boolean" || status ? found.amount : undefined), "Revenue ": revenue, "Stay ": stay, "Deposit ": type ? deposit : undefined, "Kept ": keep, "Estimate ": estimatedCost, "Rent ": rentAmount, "Limit ": confirmLimit };
  for (const value of [name, title, unitNumber && unitName(String(unitNumber), true), role, type, action, status, description]) if (value && typeof value === "string") parts.push(words(value));
  for (const value of [approve, confirm]) if (typeof value === "boolean") parts.push(value ? "Approved" : "Not approved");
  if (typeof assigned === "boolean") parts.push(assigned ? "Assigned" : "Removed");
  for (const [label, value] of Object.entries(money)) if (value && Number(value) > 0) parts.push(`${label}${naira(value)}`);
  const held = (result as { status?: string } | null)?.status;
  if (held === "checking") parts.push("Waiting to be checked");
  if (reason) parts.push(`Reason: ${words(reason)}`);
  return parts.join(" · ").slice(0, 500) || null;
}

/** Writes the log before answering: a serverless function can be paused as soon as it has replied. */
function record(req: Request, res: Response, action: string, who: { companyId: string; id: string; name: string }, propertyId?: string, quiet?: boolean) {
  const answer = res.json.bind(res);
  res.json = (body: unknown) => {
    res.json = answer;
    if (res.statusCode >= 400 || (body as { saved?: boolean } | null)?.saved === false) return answer(body);
    const place = propertyId ?? (body as { propertyId?: unknown } | null)?.propertyId;
    db.insert(activityLog).values({
      companyId: who.companyId, actorId: who.id, actorName: who.name, action, detail: quiet ? null : describe({ ...req.body }, body), propertyId: typeof place === "string" ? place : null,
    }).catch((error) => console.error("Activity log failed:", (error as Error).message)).finally(() => answer(body));
    return res;
  };
}

const text = (value: unknown) => (typeof value === "string" && value ? value : undefined);

/**
 * The gate for company staff. Their request is checked against the rules, then
 * carried out in the company's name with their reach attached. Runs before
 * every route except sign-in and account settings.
 */
export const teamGate: RequestHandler = async (req, res, next) => {
  try {
    const user = req.user;
    if (!user || (user.role !== "portfolio_staff" && user.role !== "property_manager")) return next();
    const found = ruleFor(req.method, req.baseUrl + req.path);

    if (user.role === "property_manager") {
      if (!found?.rule.log) return next();
      const [first] = [...found.records, ...Object.entries(found.rule.body ?? {}).flatMap(([field, place]) => { const id = text(req.body?.[field]); return id ? [{ place, id }] : []; })];
      const propertyId = first && await PLACES[first.place](first.id);
      record(req, res, found.rule.log, { companyId: user.id, id: user.id, name: user.name }, propertyId, found.rule.quiet);
      return next();
    }

    const refuse = () => res.status(403).json({ error: "You don't have permission to do this. Ask your company's main account." });
    if (!found || found.rule.need === "owner") return refuse();
    if (found.rule.need === "self") return next();
    const loaded = await loadStaff(user);
    if (!loaded) return refuse();
    const { context, company } = loaded, { rule } = found;
    if (typeof rule.need === "object") {
      const { can: permissions = [], sees: reports = [] } = rule.need;
      if (!permissions.some((key) => context.permissions[key]) && !reports.some((key) => context.reports[key] !== "hidden")) return refuse();
    }

    const records = [...found.records];
    for (const [field, place] of Object.entries(rule.body ?? {})) {
      const value = req.body?.[field];
      if (value === undefined || value === null || value === "") continue;
      // Anything else could be read one way here and another way later.
      if (typeof value !== "string") return res.status(400).json({ error: `${field} is not valid` });
      records.push({ place, id: value });
    }
    if (rule.required && !records.length) return res.status(400).json({ error: rule.required });
    const places = await Promise.all(records.map(({ place, id }) => PLACES[place](id)));
    // The same answer whether it doesn't exist or isn't theirs.
    if (places.some((id) => !id || !context.propertyIds.includes(id))) return res.status(404).json({ error: "Not found" });

    if (rule.log) record(req, res, rule.log, { companyId: company.id, ...context.actor }, places[0], rule.quiet);
    req.user = company;
    asStaff(context, next);
  } catch (error) {
    next(error);
  }
};
