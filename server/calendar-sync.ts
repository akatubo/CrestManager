import { and, eq, gt, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { db } from "./db.js";
import { storage } from "./storage.js";
import { FinanceError, type Tx } from "./finance.js";
import { fetchCalendar, parseCalendar, writeCalendar, type CalendarEvent } from "./ical.js";
import { ACTIVE, claimNights, defaultSettings, releaseNights, shortletPlaces } from "./shortlets.js";
import { bookingNights, bookings, calendarFeeds, properties, shortletSettings, units, type Booking, type CalendarFeed, type User } from "../shared/schema.js";
import { addDays, lagosDate } from "../shared/rent.js";
import { SOURCES, dayName, eachNight } from "../shared/shortlet.js";
import { unitName } from "../shared/places.js";

const HORIZON_DAYS = 730;

type Change = { title: string; message: string };

/** Runs inside a savepoint, so a clash undoes only this one booking. */
async function fits(tx: Tx, work: (inner: Tx) => Promise<unknown>): Promise<boolean> {
  try {
    await tx.transaction(work);
    return true;
  } catch (error) {
    if (error instanceof FinanceError) return false;
    throw error;
  }
}

/** Makes our copy of a site's bookings match what the site now says. */
async function applyEvents(tx: Tx, feed: CalendarFeed, events: CalendarEvent[], today: string): Promise<{ conflicts: CalendarFeed["conflicts"]; changes: Change[] }> {
  const site = SOURCES[feed.source];
  const [unit] = await tx.select().from(units).where(eq(units.id, feed.unitId));
  const [settings = defaultSettings(feed.unitId)] = await tx.select().from(shortletSettings).where(eq(shortletSettings.unitId, feed.unitId));
  const known = await tx.select().from(bookings).where(eq(bookings.feedId, feed.id)).for("update");
  const byUid = new Map(known.map((row) => [row.externalUid, row]));
  const conflicts: CalendarFeed["conflicts"] = [], changes: Change[] = [];
  const update = (id: string, values: Partial<Booking>) => tx.update(bookings).set({ ...values, updatedAt: new Date() }).where(eq(bookings.id, id));
  const where = (row: { checkIn: string; checkOut: string }) => `${unitName(unit.unitNumber, true)}, ${dayName(row.checkIn)} to ${dayName(row.checkOut)}`;

  // Gone from the site first, so their dates are free for what replaced them.
  const listed = new Set(events.map((event) => event.uid));
  for (const row of known) {
    if (row.status !== "booked" || row.checkOut <= today || listed.has(row.externalUid!)) continue;
    await releaseNights(tx, row.id);
    await update(row.id, { status: "cancelled", cancelledBySync: true, cancelReason: `Removed on ${site}` });
    if (row.kind === "guest") changes.push({ title: `${site} booking cancelled`, message: `${where(row)}. If money was recorded, check whether a refund is due.` });
  }

  for (const event of events) {
    if (event.checkOut <= today) continue;
    const limit = addDays(today, HORIZON_DAYS);
    if (event.checkIn >= limit) continue;
    const dates = { checkIn: event.checkIn, checkOut: event.checkOut < limit ? event.checkOut : limit };
    const row = byUid.get(event.uid);
    if (row && ["checked_out", "no_show"].includes(row.status)) continue;
    if (row?.status === "cancelled" && !row.cancelledBySync) continue; // cancelled by a person here

    if (!event.reservation) {
      // Closed dates, often just our own bookings echoed back: fill the gaps only.
      if (row) await releaseNights(tx, row.id);
      const nights = eachNight(dates.checkIn, dates.checkOut).filter((night) => night >= today);
      const taken = new Set((await tx.select({ night: bookingNights.night }).from(bookingNights).where(and(eq(bookingNights.unitId, unit.id), inArray(bookingNights.night, nights)))).map((night) => night.night));
      const free = nights.filter((night) => !taken.has(night));
      if (!free.length) {
        if (row && row.status !== "cancelled") await update(row.id, { status: "cancelled", cancelledBySync: true, cancelReason: null });
        continue;
      }
      let id = row?.id;
      if (id) await update(id, { ...dates, status: "booked", cancelledBySync: false });
      else [{ id }] = await tx.insert(bookings).values({ unitId: unit.id, propertyId: unit.propertyId, kind: "block", ...dates, source: feed.source, feedId: feed.id, externalUid: event.uid, notes: `Closed on ${site}` }).returning({ id: bookings.id });
      await tx.insert(bookingNights).values(free.map((night) => ({ unitId: unit.id, night, bookingId: id! }))).onConflictDoNothing();
      continue;
    }

    if (row) {
      const same = row.checkIn === dates.checkIn && row.checkOut === dates.checkOut;
      if (same && row.status !== "cancelled") continue;
      const next = { ...dates, status: row.status === "cancelled" ? "booked" as const : row.status, cancelledBySync: false, cancelReason: null };
      const ok = await fits(tx, async (inner) => {
        await releaseNights(inner, row.id);
        await inner.update(bookings).set({ ...next, updatedAt: new Date() }).where(eq(bookings.id, row.id));
        await claimNights(inner, { ...row, ...next });
      });
      if (!ok) conflicts.push({ uid: event.uid, ...dates });
      else changes.push({ title: `${site} booking changed`, message: where(dates) });
      continue;
    }

    const [twin] = await tx.select().from(bookings).where(and(
      eq(bookings.unitId, unit.id), eq(bookings.kind, "guest"), inArray(bookings.status, ACTIVE), isNull(bookings.externalUid),
      eq(bookings.checkIn, dates.checkIn), eq(bookings.checkOut, dates.checkOut),
    ));
    if (twin?.source === feed.source) {
      // Already typed in by hand: keep its details and follow the site from now on.
      await update(twin.id, { feedId: feed.id, externalUid: event.uid, sourceReference: twin.sourceReference ?? event.reference });
      continue;
    }
    // Booking.com doesn't say which closed dates are bookings, so an exact match is our own booking coming back.
    if (twin && feed.source === "booking_com") continue;
    const ok = await fits(tx, async (inner) => {
      const [created] = await inner.insert(bookings).values({
        unitId: unit.id, propertyId: unit.propertyId, ...dates, source: feed.source, sourceReference: event.reference, feedId: feed.id, externalUid: event.uid,
        cleaningFeeTo: settings.cleaningFeeTo,
      }).returning();
      await claimNights(inner, created);
    });
    if (ok) changes.push({ title: `New ${site} booking`, message: `${where(dates)}. Add the guest's name and the payout.` });
    else conflicts.push({ uid: event.uid, ...dates });
  }
  return { conflicts, changes };
}

export async function syncFeed(feedId: string): Promise<{ error: string | null }> {
  const [feed] = await db.select().from(calendarFeeds).where(eq(calendarFeeds.id, feedId));
  if (!feed?.importUrl) return { error: null };
  let events: CalendarEvent[];
  try {
    events = parseCalendar(feed.source, await fetchCalendar(feed.source, feed.importUrl));
  } catch (error) {
    const timedOut = (error as Error).name === "TimeoutError";
    const message = timedOut || (error as Error).message === "fetch failed" ? "The site didn't answer. It will be tried again." : (error as Error).message;
    await db.update(calendarFeeds).set({ lastTriedAt: new Date(), lastError: message.slice(0, 300) }).where(eq(calendarFeeds.id, feedId));
    return { error: message };
  }
  const result = await db.transaction(async (tx) => {
    // Two syncs of one calendar take turns. The link may have changed meanwhile.
    const [locked] = await tx.select().from(calendarFeeds).where(eq(calendarFeeds.id, feedId)).for("update");
    if (!locked || locked.importUrl !== feed.importUrl) return null;
    const { conflicts, changes } = await applyEvents(tx, locked, events, lagosDate());
    const before = new Set(locked.conflicts.map((row) => `${row.uid}${row.checkIn}${row.checkOut}`));
    for (const row of conflicts) {
      if (!before.has(`${row.uid}${row.checkIn}${row.checkOut}`)) changes.push({ title: "Possible double booking", message: `${SOURCES[feed.source]} has a booking from ${dayName(row.checkIn)} to ${dayName(row.checkOut)} on dates that are already taken here.` });
    }
    const now = new Date();
    await tx.update(calendarFeeds).set({ conflicts, lastTriedAt: now, lastSyncedAt: now, lastError: null }).where(eq(calendarFeeds.id, feedId));
    return { changes, first: !locked.lastSyncedAt };
  });
  if (result?.changes.length) {
    const [place] = await db.select({ property: properties, unitNumber: units.unitNumber }).from(units).innerJoin(properties, eq(units.propertyId, properties.id)).where(eq(units.id, feed.unitId));
    // Connecting a busy calendar shouldn't send dozens of alerts.
    const changes = result.changes.length > 3 || result.first
      ? [...result.changes.filter((change) => change.title === "Possible double booking").slice(0, 3), { title: "Shortlet calendar updated", message: `${result.changes.length} change${result.changes.length === 1 ? "" : "s"} from ${SOURCES[feed.source]} for ${unitName(place.unitNumber)}, ${place.property.name}` }]
      : result.changes;
    for (const userId of Array.from(new Set([place.property.managerId ?? place.property.ownerId]))) {
      for (const change of changes) await storage.createNotification({ userId, type: "shortlet", ...change, relatedId: feed.unitId, isRead: false }, { propertyId: place.property.id });
    }
  }
  return { error: null };
}

async function syncAll(feedIds: string[]) {
  let failed = 0;
  for (let i = 0; i < feedIds.length; i += 5) {
    const results = await Promise.allSettled(feedIds.slice(i, i + 5).map(syncFeed));
    for (const result of results) {
      if (result.status === "rejected") { failed++; console.error("Calendar sync failed:", (result.reason as Error).message); }
      else if (result.value.error) failed++;
    }
  }
  return { synced: feedIds.length - failed, failed };
}

const stale = (minutes: number) => or(isNull(calendarFeeds.lastTriedAt), sql`${calendarFeeds.lastTriedAt} < NOW() - make_interval(mins => ${minutes})`);

/** Opening the calendar refreshes anything older than 15 minutes; the button waits only one. */
export async function syncMine(user: User, force: boolean) {
  const ids = (await shortletPlaces(user)).map((place) => place.unit.id);
  if (!ids.length) return { synced: 0, failed: 0 };
  const feeds = await db.select({ id: calendarFeeds.id }).from(calendarFeeds)
    .where(and(inArray(calendarFeeds.unitId, ids), isNotNull(calendarFeeds.importUrl), stale(force ? 1 : 15)));
  return syncAll(feeds.map((feed) => feed.id));
}

export async function syncEveryone() {
  const feeds = await db.select({ id: calendarFeeds.id }).from(calendarFeeds).where(and(isNotNull(calendarFeeds.importUrl), stale(15)))
    .orderBy(sql`${calendarFeeds.lastTriedAt} NULLS FIRST`).limit(200);
  return syncAll(feeds.map((feed) => feed.id));
}

/**
 * Our dates for one site. Leaves out that site's own bookings, and any site's
 * "closed" dates, because sending those back would keep them closed for ever.
 */
export async function exportCalendar(token: string): Promise<string | null> {
  const [feed] = await db.select().from(calendarFeeds).where(eq(calendarFeeds.exportToken, token));
  if (!feed) return null;
  const rows = await db.select({ id: bookings.id, checkIn: bookings.checkIn, checkOut: bookings.checkOut }).from(bookings).where(and(
    eq(bookings.unitId, feed.unitId), inArray(bookings.status, ACTIVE), gt(bookings.checkOut, addDays(lagosDate(), -30)),
    or(isNull(bookings.feedId), and(sql`${bookings.feedId} <> ${feed.id}`, eq(bookings.kind, "guest"))),
  ));
  return writeCalendar(rows);
}
