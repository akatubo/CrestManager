import { AsyncLocalStorage } from "node:async_hooks";
import { and, eq, inArray, isNotNull, isNull, or, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { properties, type Property } from "../shared/schema.js";
import { toKobo } from "../shared/rent.js";
import type { Permissions, Permission, Report, Reports } from "../shared/team.js";

/**
 * A staff member works in the company's name: the request runs as the company's
 * user, and this says who is really there and how far they can reach. Nobody
 * else has a context, so for them every check below passes.
 */
export type TeamContext = {
  actor: { id: string; name: string };
  companyId: string;
  permissions: Permissions;
  reports: Reports;
  confirmLimit: string;
  propertyIds: string[];
};

const current = new AsyncLocalStorage<TeamContext>();
export const asStaff = <T>(context: TeamContext, work: () => T): T => current.run(context, work);
export const staff = () => current.getStore();
/** Keeps the context across code that answers from its own events, like upload parsing. */
export const keepContext = <T extends unknown[]>(work: (...args: T) => void) => AsyncLocalStorage.bind(work);

export const inScope = (propertyId: string) => staff()?.propertyIds.includes(propertyId) ?? true;

/** Condition for "properties this company manages", narrowed to a staff member's own. */
export function managedBy(companyId: string): SQL {
  const mine = eq(properties.managerId, companyId), context = staff();
  if (!context) return mine;
  return and(mine, context.propertyIds.length ? inArray(properties.id, context.propertyIds) : sql`false`)!;
}

/** The same question about a property already loaded. */
export const manages = (userId: string, property: Pick<Property, "id" | "managerId">) => property.managerId === userId && inScope(property.id);

export const may = (permission: Permission) => staff()?.permissions[permission] ?? true;
export const sees = (report: Report) => (staff()?.reports[report] ?? "view") !== "hidden";
export const staffId = () => staff()?.actor.id ?? null;

/** Staff may settle money themselves only with the permission, and only up to their limit. */
export function withinLimit(amount: string | bigint) {
  const context = staff();
  if (!context) return true;
  return context.permissions.confirm_money && (typeof amount === "bigint" ? amount : toKobo(amount)) <= toKobo(context.confirmLimit);
}

type Entry = { enteredBy: string | null; checkedBy: string | null };
/** A landlord isn't shown what staff recorded until the company has let it through. */
export const hiddenFromLandlord = (row: Entry) => !!row.enteredBy && !row.checkedBy;
export const shownToLandlord = (table: Record<keyof Entry, AnyColumn>) => or(isNull(table.enteredBy), isNotNull(table.checkedBy))!;
