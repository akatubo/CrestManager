import type { Express } from "express";
import { z } from "zod";
import { storage } from "./storage.js";
import { forOwnersAndManagers, handle } from "./finance-routes.js";
import * as hotels from "./hotels.js";
import { calendarDateSchema, nonNegativeMoneySchema, positiveMoneySchema, type Property, type User } from "../shared/schema.js";
import { dayName } from "../shared/shortlet.js";
import { CATEGORIES, nairaText, type Category } from "../shared/hotel.js";

const signedMoney = z.string().trim().regex(/^-?\d{1,12}(\.\d{1,2})?$/, "Enter an amount with no more than two decimals");
const text = (max: number) => z.string().trim().max(max).transform((value) => value || undefined).optional();
const number = z.number().int().min(0).max(10_000);
const optionalNumber = number.nullable().default(null);
const category = z.enum(Object.keys(CATEGORIES) as [Category, ...Category[]]);
const codes = z.array(z.object({ code: z.string().min(1).max(40), category })).max(500);
const ledger = z.object({ opening: signedMoney, debits: signedMoney, credits: signedMoney, closing: signedMoney });

const daySchema = z.object({
  manager: z.object({
    rooms: number.min(1, "Enter how many rooms the hotel has"), outOfOrder: number, sold: number, roomRevenue: signedMoney,
    arrivals: optionalNumber, departures: optionalNumber, stayovers: optionalNumber, noShows: optionalNumber, cancellations: optionalNumber,
  }).optional(),
  transactions: z.array(z.object({ code: z.string().trim().min(1).max(40), description: z.string().trim().min(1).max(200), debit: signedMoney, credit: signedMoney })).min(1).max(500)
    .refine((rows) => new Set(rows.map((row) => row.code)).size === rows.length, "Each code can only be listed once").optional(),
  ledgers: z.object({ guest: ledger, receivable: ledger, deposit: ledger, package: ledger }).partial().optional(),
  codes: codes.optional(), confirmed: z.boolean().default(false),
}).refine((value) => value.manager || value.transactions || value.ledgers, "Add at least one report");

const payoutSchema = z.object({
  periodFrom: calendarDateSchema, periodTo: calendarDateSchema, paidOn: calendarDateSchema,
  revenue: positiveMoneySchema, deductions: nonNegativeMoneySchema.default("0"), deductionsNote: text(500), reference: text(200), confirmed: z.boolean().default(false),
});

const range = (query: unknown) => z.object({ from: calendarDateSchema, to: calendarDateSchema }).parse(query);
const other = (user: User, property: Property) => (property.ownerId === user.id ? property.managerId : property.ownerId);
const notify = (userId: string | null, title: string, message: string, relatedId: string /* always the property */) =>
  userId ? storage.createNotification({ userId, type: "hotel", title, message, relatedId, isRead: false }, { propertyId: relatedId }) : undefined;

export function registerHotelRoutes(app: Express) {
  const guard = forOwnersAndManagers;

  app.get("/api/hotels", guard, handle((_req, user) => hotels.listHotels(user)));
  app.get("/api/hotels/:id", guard, handle((req, user) => {
    const { month } = z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Choose a month").optional() }).parse(req.query);
    return hotels.getHotelMonth(user, req.params.id, month);
  }));
  app.get("/api/hotels/:id/report", guard, handle((req, user) => {
    const { from, to } = range(req.query);
    return hotels.getHotelReport(user, req.params.id, from, to);
  }));
  app.get("/api/hotels/:id/reported", guard, handle((req, user) => {
    const { from, to } = range(req.query);
    return hotels.getReported(user, req.params.id, from, to);
  }));

  app.put("/api/hotels/:id/days/:day", guard, handle(async (req, user) => {
    const day = calendarDateSchema.parse(req.params.day);
    const result = await hotels.saveDay(user, req.params.id, day, daySchema.parse(req.body));
    if (!result.saved) return result;
    if (result.changed) await notify(other(user, result.property), "Hotel figures changed", `${result.property.name}, ${dayName(day)}`, result.property.id);
    return { saved: true };
  }));
  app.delete("/api/hotels/:id/days/:day", guard, handle(async (req, user) => {
    const day = calendarDateSchema.parse(req.params.day);
    const { property } = await hotels.removeDay(user, req.params.id, day);
    await notify(other(user, property), "Hotel figures removed", `${property.name}, ${dayName(day)}`, property.id);
    return { ok: true };
  }));
  app.put("/api/hotels/:id/codes", guard, handle((req, user) => hotels.saveCodes(user, req.params.id, z.object({ codes }).parse(req.body).codes)));

  app.post("/api/hotels/:id/payouts", guard, handle(async (req, user) => {
    const result = await hotels.recordPayout(user, req.params.id, payoutSchema.parse(req.body));
    if (!result.saved) return result;
    await notify(other(user, result.property), "Hotel payout recorded", `${nairaText(result.payout.amount)} from ${result.property.name}`, result.property.id);
    return { saved: true, payout: result.payout };
  }));
  app.post("/api/hotels/payouts/:id/reverse", guard, handle(async (req, user) => {
    const { reason } = z.object({ reason: z.string().trim().min(3, "Give a short reason").max(500) }).parse(req.body);
    const { payout, property } = await hotels.reversePayout(user, req.params.id, reason);
    await notify(other(user, property), "Hotel payout reversed", `${nairaText(payout.amount)} from ${property.name}: ${reason}`, property.id);
    return payout;
  }));
}

/** Once a day, tells whoever keeps the figures about days that were missed. */
export async function sendHotelReminders(today?: string) {
  const gaps = await hotels.claimMissingDays(today);
  for (const { property, message } of gaps) await notify(property.managerId ?? property.ownerId, "Hotel figures missing", message, property.id);
  return gaps.length;
}
