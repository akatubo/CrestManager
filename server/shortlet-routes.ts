import type { Express } from "express";
import { z } from "zod";
import { storage } from "./storage.js";
import { FinanceError } from "./finance.js";
import { askForCheck, checkSchema, forOwnersAndManagers, handle } from "./finance-routes.js";
import { hiddenFromLandlord } from "./team-context.js";
import { isCronCall } from "./app-routes.js";
import { exportCalendar, syncEveryone, syncFeed, syncMine } from "./calendar-sync.js";
import { isCalendarUrl } from "./ical.js";
import * as shortlets from "./shortlets.js";
import { calendarDateSchema, nonNegativeMoneySchema, positiveMoneySchema, type Booking, type Property, type Unit, type User } from "../shared/schema.js";
import { dayName } from "../shared/shortlet.js";
import { unitName } from "../shared/places.js";

const text = (max: number) => z.string().trim().max(max).transform((value) => value || undefined).optional();
/** For details that can be cleared by saving an empty box. */
const detail = (max: number) => z.string().trim().max(max).transform((value) => value || null).optional();
const reason = z.string().trim().min(3, "Give a short reason").max(500);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter a time like 14:00");
const optionalRate = z.preprocess((value) => (value === "" ? null : value), positiveMoneySchema.nullable());

const details = {
  checkIn: calendarDateSchema, checkOut: calendarDateSchema,
  guestName: detail(200), guestPhone: detail(40),
  guestEmail: z.preprocess((value) => (value === "" ? null : value), z.string().trim().email("Enter a valid email").max(200).nullable().optional()),
  guests: z.number().int().min(1).max(50).optional(),
  source: z.enum(["direct", "airbnb", "booking_com", "other"]).optional(), sourceReference: detail(100),
  accommodation: nonNegativeMoneySchema.optional(), cleaningFee: nonNegativeMoneySchema.optional(), deposit: nonNegativeMoneySchema.optional(),
  notes: detail(2000),
};
const createSchema = z.object({ unitId: z.string().min(1), kind: z.enum(["guest", "block"]), ...details })
  .refine((input) => input.kind === "block" || !!input.guestName, { path: ["guestName"], message: "Enter the guest's name" });
const updateSchema = z.object(details).partial().refine((input) => Object.keys(input).length > 0, "Nothing to change");

const paid = { method: z.enum(["card", "bank_transfer", "cash", "other"]).optional(), reference: text(200), paidOn: calendarDateSchema };
const moneySchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("payment"), stay: nonNegativeMoneySchema.optional(), deposit: nonNegativeMoneySchema.optional(), ...paid }),
  z.object({ type: z.literal("refund"), amount: positiveMoneySchema, reason, ...paid }),
  z.object({ type: z.literal("settle_deposit"), keep: nonNegativeMoneySchema.default("0"), reason: text(500), ...paid }),
]);

const settingsSchema = z.object({
  nightlyRate: positiveMoneySchema, weeklyRate: optionalRate, weekendRate: optionalRate,
  cleaningFee: nonNegativeMoneySchema, cleaningFeeTo: z.enum(["manager", "landlord"]), deposit: nonNegativeMoneySchema,
  minNights: z.number().int().min(1).max(365), maxGuests: z.number().int().min(1).max(50),
  checkInTime: time, checkOutTime: time,
  cleanerId: z.preprocess((value) => value || null, z.string().nullable()),
});

const naira = (amount: string) => `₦${Number(amount).toLocaleString("en-NG")}`;
const notify = (userId: string | null | undefined, title: string, message: string, relatedId: string, propertyId?: string, also?: string | null) =>
  userId ? storage.createNotification({ userId, type: "shortlet", title, message, relatedId, isRead: false }, propertyId ? { propertyId, also } : undefined) : undefined;
const other = (user: User, property: Property) => (property.ownerId === user.id ? property.managerId : property.ownerId);
const stay = (booking: Booking, unit: Unit, property: Property) => `${unitName(unit.unitNumber, true)}, ${property.name}, ${dayName(booking.checkIn)} to ${dayName(booking.checkOut)}`;

const range = (query: unknown) => z.object({ from: calendarDateSchema, to: calendarDateSchema }).parse(query);

export function registerShortletRoutes(app: Express) {
  const guard = forOwnersAndManagers;

  app.get("/api/shortlets/calendar", guard, handle((req, user) => {
    const { from, to } = range(req.query);
    return shortlets.getCalendar(user, from, to);
  }));
  app.get("/api/shortlets/reports", guard, handle((req, user) => {
    const { from, to } = range(req.query);
    return shortlets.getReport(user, from, to);
  }));

  app.post("/api/shortlets/bookings", guard, handle(async (req, user) => {
    const { booking, unit, property } = await shortlets.createBooking(user, createSchema.parse(req.body));
    await notify(other(user, property), booking.kind === "guest" ? "New shortlet booking" : "Shortlet dates closed", stay(booking, unit, property), booking.id, property.id);
    return booking;
  }, 201));
  app.get("/api/shortlets/bookings/:id", guard, handle((req, user) => shortlets.getBooking(user, req.params.id)));
  app.patch("/api/shortlets/bookings/:id", guard, handle((req, user) => shortlets.updateBooking(user, req.params.id, updateSchema.parse(req.body))));

  app.post("/api/shortlets/bookings/:id/status", guard, handle(async (req, user) => {
    const input = z.object({ action: z.enum(["check_in", "check_out", "cancel", "no_show"]), reason: text(500) }).parse(req.body);
    const { booking, unit, property, cleanerId } = await shortlets.changeStay(user, req.params.id, input.action, input.reason);
    if (input.action === "check_out") await notify(cleanerId, "Unit to clean", `${unitName(unit.unitNumber, true)}, ${property.name}. The guest has checked out.`, booking.id);
    if (booking.kind === "guest" && (input.action === "cancel" || input.action === "no_show")) {
      await notify(other(user, property), input.action === "cancel" ? "Shortlet booking cancelled" : "Shortlet guest didn't arrive", `${stay(booking, unit, property)}${input.reason ? `: ${input.reason}` : ""}`, booking.id, property.id);
    }
    return booking;
  }));

  app.post("/api/shortlets/bookings/:id/money", guard, handle(async (req, user) => {
    const input = moneySchema.parse(req.body);
    if (input.type === "payment") {
      const saved = await shortlets.recordPayment(user, req.params.id, input);
      if (saved.status === "checking") await askForCheck(user.id, saved.property.id, saved.amount, "Shortlet payment", `${naira(saved.amount)}. ${stay(saved.booking, saved.unit, saved.property)}`, saved.booking.id);
      return { ok: true, status: saved.status };
    }
    const result = input.type === "refund"
      ? await shortlets.requestRefund(user, req.params.id, input)
      : await shortlets.settleDeposit(user, req.params.id, input);
    const { row, booking, unit, property } = result;
    const held = "held" in result ? result.held : row?.status === "checking";
    if (held) {
      const amount = "returned" in result ? result.returned : row!.amount;
      await askForCheck(user.id, property.id, amount, input.type === "refund" ? "Shortlet refund" : "Deposit return", `${naira(amount)}. ${stay(booking, unit, property)}`, booking.id);
      return { ...(row ?? { ok: true }), status: "checking" };
    }
    if (row) {
      const what = row.type === "refund" ? "refund" : "deposit deduction";
      await notify(other(user, property), row.status === "pending" ? `Shortlet ${what} to approve` : `Shortlet ${what} made`, `${naira(row.amount)}: ${row.reason}. ${stay(booking, unit, property)}`, booking.id, property.id);
    }
    return row ?? { ok: true };
  }, 201));
  app.post("/api/shortlets/money/:id/check", guard, handle(async (req, user) => {
    const input = checkSchema.parse(req.body);
    const { row, booking, unit, property } = await shortlets.checkMoney(user, req.params.id, input.approve, input.reason);
    const message = `${naira(row.amount)}${row.reason ? `: ${row.reason}` : ""}. ${stay(booking, unit, property)}`;
    if (row.status === "pending") await notify(property.ownerId, `Shortlet ${row.type === "refund" ? "refund" : "deposit deduction"} to approve`, message, booking.id);
    if (!input.approve) await notify(row.enteredBy, "Shortlet entry not accepted", `${message}${input.reason ? `. ${input.reason}` : ""}`, booking.id);
    return row;
  }));
  app.post("/api/shortlets/money/:id/decision", guard, handle(async (req, user) => {
    const input = z.object({ approve: z.boolean(), reason: text(500) }).parse(req.body);
    const { row, booking, unit, property } = await shortlets.decideMoney(user, req.params.id, input.approve, input.reason);
    const what = row.type === "refund" ? "refund" : "deposit deduction";
    // A manager who withdraws a request is the one who made it.
    const target = row.recordedBy === user.id ? other(user, property) : row.recordedBy;
    // A landlord who was never asked has nothing to be told.
    if (!hiddenFromLandlord(row)) await notify(target, `Shortlet ${what} ${input.approve ? "approved" : row.recordedBy === user.id ? "withdrawn" : "rejected"}`, `${naira(row.amount)}. ${stay(booking, unit, property)}${input.reason ? `: ${input.reason}` : ""}`, booking.id, property.id, row.enteredBy);
    return row;
  }));
  app.post("/api/shortlets/money/:id/reverse", guard, handle(async (req, user) => {
    const input = z.object({ reason }).parse(req.body);
    const { row, booking, unit, property } = await shortlets.reverseMoney(user, req.params.id, input.reason);
    await notify(other(user, property), "Shortlet money record reversed", `${naira(row.amount)}: ${input.reason}. ${stay(booking, unit, property)}`, booking.id, property.id);
    return row;
  }));

  app.get("/api/shortlets/units/:id/settings", guard, handle((req, user) => shortlets.getUnitSettings(user, req.params.id)));
  app.put("/api/shortlets/units/:id/settings", guard, handle((req, user) => shortlets.saveUnitSettings(user, req.params.id, settingsSchema.parse(req.body))));
  app.post("/api/shortlets/units/:id/ready", guard, handle((req, user) => shortlets.markReady(user, req.params.id)));

  app.post("/api/shortlets/units/:id/feeds", guard, handle(async (req, user) => {
    const input = z.object({ source: z.enum(["airbnb", "booking_com"]), importUrl: z.preprocess((value) => value || null, z.string().trim().max(1000).nullable()) }).parse(req.body);
    if (input.importUrl && !isCalendarUrl(input.source, input.importUrl)) {
      throw new FinanceError(400, `Paste the calendar link from ${input.source === "airbnb" ? "Airbnb" : "Booking.com"}. It starts with https://`);
    }
    const feed = await shortlets.saveFeed(user, req.params.id, input.source, input.importUrl);
    return { ...feed, lastError: (await syncFeed(feed.id)).error };
  }, 201));
  app.delete("/api/shortlets/feeds/:id", guard, handle((req, user) => shortlets.removeFeed(user, req.params.id)));
  app.post("/api/shortlets/sync", guard, handle((req, user) => syncMine(user, z.object({ force: z.boolean().default(false) }).parse(req.body ?? {}).force)));

  // Airbnb and Booking.com read this without signing in. The long random name is the key.
  app.get("/api/calendar/:file", async (req, res, next) => {
    try {
      const token = /^([a-f0-9]{48})\.ics$/.exec(req.params.file)?.[1];
      const calendar = token && await exportCalendar(token);
      if (!calendar) return res.sendStatus(404);
      res.set("Cache-Control", "no-store").type("text/calendar; charset=utf-8").send(calendar);
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/cron/calendars", async (req, res, next) => {
    try {
      if (!isCronCall(req)) return res.sendStatus(401);
      res.json(await syncEveryone());
    } catch (error) {
      next(error);
    }
  });
}
