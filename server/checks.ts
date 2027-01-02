import { and, eq, inArray } from "drizzle-orm";
import { db } from "./db.js";
import { bookingMoney, bookings, expenses, maintenanceRequests, payments, properties, units, users } from "../shared/schema.js";
import { lagosDate } from "../shared/rent.js";
import { managedBy, withinLimit } from "./team-context.js";
import { unitName } from "../shared/places.js";

const MONEY_NAMES = { payment: "Guest payment", deposit: "Guest deposit", refund: "Guest refund", deposit_return: "Deposit return", deposit_keep: "Deposit kept" } as const;

/** Every money record waiting for the company, oldest first, and whether this person may settle it. */
export async function getChecks(companyId: string) {
  const mine = managedBy(companyId);
  const [rent, costs, repairs, guests] = await Promise.all([
    db.select({ row: payments, unit: units.unitNumber, property: properties.name, tenant: users.name }).from(payments)
      .innerJoin(units, eq(units.id, payments.unitId)).innerJoin(properties, eq(properties.id, units.propertyId)).innerJoin(users, eq(users.id, payments.tenantId))
      .where(and(mine, eq(payments.status, "pending"), eq(payments.isDemo, false))),
    db.select({ row: expenses, property: properties.name }).from(expenses).innerJoin(properties, eq(properties.id, expenses.propertyId)).where(and(mine, eq(expenses.status, "checking"))),
    db.select({ row: maintenanceRequests, property: properties.name }).from(maintenanceRequests).innerJoin(properties, eq(properties.id, maintenanceRequests.propertyId))
      .where(and(mine, eq(maintenanceRequests.costChecking, true))),
    db.select({ row: bookingMoney, guest: bookings.guestName, unit: units.unitNumber, property: properties.name }).from(bookingMoney).innerJoin(bookings, eq(bookings.id, bookingMoney.bookingId))
      .innerJoin(units, eq(units.id, bookings.unitId)).innerJoin(properties, eq(properties.id, bookings.propertyId)).where(and(mine, eq(bookingMoney.status, "checking"))),
  ]);
  const people = Array.from(new Set([...rent.map(({ row }) => row.enteredBy), ...costs.map(({ row }) => row.enteredBy), ...repairs.map(({ row }) => row.costEnteredBy), ...guests.map(({ row }) => row.enteredBy)].filter((id): id is string => !!id)));
  const names = new Map(people.length ? (await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, people))).map((person) => [person.id, person.name]) : []);
  const item = (kind: "rent" | "expense" | "repair" | "guest", id: string, what: string, where: string, amount: string, by: string | null, at: Date, extra: { link?: string; toLandlord?: boolean; fallback?: string } = {}) =>
    ({ kind, id, what, where, amount, enteredBy: (by && names.get(by)) || extra.fallback || null, date: lagosDate(at), at: at.getTime(), link: extra.link ?? null, toLandlord: !!extra.toLandlord, canConfirm: withinLimit(amount) });
  return [
    ...rent.map(({ row, unit, property, tenant }) => {
      const taken = Number(row.paidAmount ?? 0) > Number(row.amount) ? row.paidAmount! : row.amount;
      return item("rent", row.id, `Rent from ${tenant}`, `${unitName(unit, true)}, ${property}`, taken, row.enteredBy, row.paymentDate, { fallback: row.recordedBy === row.tenantId ? tenant : undefined });
    }),
    ...costs.map(({ row, property }) => item("expense", row.id, row.description, property, row.amount, row.enteredBy, row.createdAt, { toLandlord: true })),
    ...repairs.map(({ row, property }) => item("repair", row.id, `Repair estimate: ${row.title}`, property, row.estimatedCost ?? "0", row.costEnteredBy, row.updatedAt ?? row.createdAt, { toLandlord: true })),
    ...guests.map(({ row, guest, unit, property }) => item("guest", row.id, `${MONEY_NAMES[row.type]}${guest ? `, ${guest}` : ""}`, `${unitName(unit, true)}, ${property}`, row.amount, row.enteredBy, row.createdAt,
      { link: `/shortlets/bookings/${row.bookingId}`, toLandlord: row.type === "refund" || row.type === "deposit_keep" })),
  ].sort((a, b) => a.at - b.at).map(({ at, ...row }) => row);
}
