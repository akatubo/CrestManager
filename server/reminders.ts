import { eq, inArray, sql } from "drizzle-orm";
import { db } from "./db.js";
import { storage } from "./storage.js";
import { rentScheduleFor, type ScheduleRow } from "./finance.js";
import { properties, rentReminders } from "../shared/schema.js";
import { lagosDate, toKobo } from "../shared/rent.js";
import { unitName } from "../shared/places.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const WINDOW_DAYS = 7;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
const showDate = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/**
 * Up to a week before rent is due, on the day, and once when it becomes overdue.
 * Older arrears are left alone, so switching this on doesn't message everyone
 * about the past.
 */
export function reminderStage(dueDate: string, today: string): "soon" | "today" | "overdue" | null {
  const days = daysBetween(today, dueDate);
  if (Math.abs(days) > WINDOW_DAYS) return null;
  return days > 0 ? "soon" : days === 0 ? "today" : "overdue";
}

const TITLES = { soon: "Rent due soon", today: "Rent due today", overdue: "Rent overdue" } as const;

async function remind(row: ScheduleRow, stage: keyof typeof TITLES, managerId: string | null, ownerId: string | null): Promise<boolean> {
  const key = `${row.key}:${stage}`;
  // Claimed first, so two runs at the same time can't both send it.
  const [claimed] = await db.insert(rentReminders).values({ key }).onConflictDoNothing().returning();
  if (!claimed) return false;
  const what = `₦${Number(row.remaining).toLocaleString("en-NG")} for ${unitName(row.unitNumber)}, ${row.propertyName}`;
  const when = stage === "soon" ? `is due on ${showDate(row.dueDate)}` : stage === "today" ? "is due today" : `was due on ${showDate(row.dueDate)}`;
  try {
    await storage.createNotification({ userId: row.tenantId, type: "rent", title: TITLES[stage], message: `${what} ${when}`, relatedId: row.leaseId, isRead: false });
  } catch (error) {
    await db.delete(rentReminders).where(eq(rentReminders.key, key));
    throw error;
  }
  if (stage === "overdue" && managerId) {
    await storage.createNotification({ userId: managerId, type: "rent", title: "Tenant rent overdue", message: `${row.tenantName}: ${what} ${when}`, relatedId: row.leaseId, isRead: false }, { propertyId: row.propertyId });
  }
  if (stage === "overdue" && ownerId && ownerId !== managerId) {
    await storage.createNotification({ userId: ownerId, type: "rent", title: "Tenant rent overdue", message: `${row.tenantName}: ${what} ${when}`, relatedId: row.leaseId, isRead: false });
  }
  return true;
}

/** Meant to run once a day. Running it again sends nothing twice. */
export async function sendRentReminders(today = lagosDate()): Promise<{ sent: number; failed: number }> {
  const until = new Date(Date.parse(today) + WINDOW_DAYS * DAY_MS).toISOString().slice(0, 10);
  const due = (await rentScheduleFor(sql`true`, until)).flatMap((row) => {
    const stage = reminderStage(row.dueDate, today);
    // Nothing to chase while a payment covering it is waiting to be checked.
    return stage && toKobo(row.remaining) > toKobo(row.pending) ? [{ row, stage }] : [];
  });
  const propertyIds = Array.from(new Set(due.map(({ row }) => row.propertyId)));
  const people = new Map(propertyIds.length
    ? (await db.select({ id: properties.id, managerId: properties.managerId, ownerId: properties.ownerId }).from(properties).where(inArray(properties.id, propertyIds))).map((p) => [p.id, p])
    : []);
  let sent = 0, failed = 0;
  for (let i = 0; i < due.length; i += 10) {
    const results = await Promise.allSettled(due.slice(i, i + 10).map(({ row, stage }) => remind(row, stage, people.get(row.propertyId)?.managerId ?? null, people.get(row.propertyId)?.ownerId ?? null)));
    for (const result of results) {
      if (result.status === "rejected") { failed++; console.error("Rent reminder failed:", (result.reason as Error).message); }
      else if (result.value) sent++;
    }
  }
  return { sent, failed };
}
