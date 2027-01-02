import { and, asc, desc, eq, inArray, isNotNull, lt, sql } from "drizzle-orm";
import { db, databaseError } from "./db.js";
import { FinanceError, rentScheduleFor, type Tx } from "./finance.js";
import {
  activityLog, companySettings, leases, maintenanceRequests, portfolioProperties, portfolios, properties, propertyLeads, teamAccess, teamAssignments, teamMembers, users,
  type TeamMember, type User,
} from "../shared/schema.js";
import { addDays, fromKobo, lagosDate, toKobo } from "../shared/rent.js";
import { ROLE_DEFAULTS, type Permissions, type Reports, type TeamAccess, type TeamRole } from "../shared/team.js";
import { staff, type TeamContext } from "./team-context.js";

// ------------------------------------------------------------
// Who someone is, and what they can reach
// ------------------------------------------------------------

/** Everything a signed-in staff member's request needs, or nothing if their access is off. */
export async function loadStaff(user: Pick<User, "id" | "name">): Promise<{ context: TeamContext; company: User } | undefined> {
  const [row] = await db.select({ member: teamMembers, company: users }).from(teamMembers).innerJoin(users, eq(teamMembers.companyId, users.id))
    .where(and(eq(teamMembers.userId, user.id), eq(teamMembers.status, "active")));
  if (!row) return;
  const reach = await db.select({ id: teamAccess.propertyId }).from(teamAccess).where(eq(teamAccess.userId, user.id));
  const { permissions, reports, confirmLimit, companyId } = row.member;
  return { company: row.company, context: { actor: { id: user.id, name: user.name }, companyId, permissions, reports, confirmLimit, propertyIds: reach.map(({ id }) => id) } };
}

export async function activeMember(userId: string): Promise<TeamMember | undefined> {
  const [member] = await db.select().from(teamMembers).where(and(eq(teamMembers.userId, userId), eq(teamMembers.status, "active")));
  return member;
}

/** Staff use the manager's screens, so they are shown as one, with what they can do alongside. */
export async function describeStaff(userId: string): Promise<TeamAccess | undefined> {
  const [row] = await db.select({ member: teamMembers, companyName: users.name }).from(teamMembers).innerJoin(users, eq(teamMembers.companyId, users.id)).where(eq(teamMembers.userId, userId));
  return row && { role: row.member.role, permissions: row.member.permissions, reports: row.member.reports, confirmLimit: row.member.confirmLimit, companyId: row.member.companyId, companyName: row.companyName };
}

/** The person who answers for a property, while they can still reach it. */
export async function leadOf(propertyId: string) {
  const [lead] = await db.select({ member: teamMembers, name: users.name }).from(propertyLeads)
    .innerJoin(teamAccess, and(eq(teamAccess.propertyId, propertyLeads.propertyId), eq(teamAccess.userId, propertyLeads.userId)))
    .innerJoin(teamMembers, eq(teamMembers.userId, propertyLeads.userId)).innerJoin(users, eq(users.id, propertyLeads.userId))
    .where(eq(propertyLeads.propertyId, propertyId));
  return lead;
}

// ------------------------------------------------------------
// Alerts
// ------------------------------------------------------------

/** An alert must not show someone what their own screens hide. */
function canBeTold({ permissions: can, reports }: TeamMember, type: string) {
  const sees = (report: keyof Reports) => reports[report] !== "hidden";
  const money = can.record_money || can.confirm_money;
  if (type === "rent" || type === "payment") return money || sees("rent");
  if (type === "finance") return money || sees("income");
  if (type === "shortlet") return can.shortlets || sees("shortlets");
  if (type === "hotel") return can.hotels || sees("hotels");
  if (type === "application") return can.leases;
  if (type.startsWith("maintenance")) return can.maintenance || sees("maintenance");
  return true;
}

/** An alert for a property's manager goes to whoever answers for it, with the owner copied in if they want. */
export async function alertRecipients(userId: string, type: string, propertyId: string): Promise<string[]> {
  const [property] = await db.select({ managerId: properties.managerId }).from(properties).where(eq(properties.id, propertyId));
  if (property?.managerId !== userId) return [userId];
  const lead = await leadOf(propertyId);
  if (!lead || !canBeTold(lead.member, type)) return [userId];
  const [settings] = await db.select().from(companySettings).where(eq(companySettings.companyId, userId));
  const people = (settings?.copyAlerts ?? true) ? [lead.member.userId, userId] : [lead.member.userId];
  return people.filter((id) => id !== staff()?.actor.id);
}

/** Who can let a held entry through: the owner, and anyone on the property whose limit covers it. */
export async function checkersFor(companyId: string, propertyId: string, amount: string): Promise<string[]> {
  const rows = await db.select({ member: teamMembers }).from(teamAccess).innerJoin(teamMembers, eq(teamMembers.userId, teamAccess.userId))
    .where(and(eq(teamAccess.propertyId, propertyId), eq(teamAccess.companyId, companyId)));
  const able = rows.filter(({ member }) => member.permissions.confirm_money && toKobo(member.confirmLimit) >= toKobo(amount)).map(({ member }) => member.userId);
  return [companyId, ...able].filter((id) => id !== staff()?.actor.id);
}

// ------------------------------------------------------------
// The team
// ------------------------------------------------------------

const names = { id: users.id, name: users.name, email: users.email };

async function requireMember(tx: Tx | typeof db, companyId: string, userId: string) {
  const [member] = await tx.select().from(teamMembers).where(and(eq(teamMembers.userId, userId), eq(teamMembers.companyId, companyId)));
  if (!member) throw new FinanceError(404, "Team member not found");
  return member;
}

async function requireOwned(tx: Tx | typeof db, companyId: string, propertyIds: string[], portfolioIds: string[] = []) {
  const [found, sets] = await Promise.all([
    propertyIds.length ? tx.select({ id: properties.id }).from(properties).where(and(eq(properties.managerId, companyId), inArray(properties.id, propertyIds))) : [],
    portfolioIds.length ? tx.select({ id: portfolios.id }).from(portfolios).where(and(eq(portfolios.companyId, companyId), inArray(portfolios.id, portfolioIds))) : [],
  ]);
  if (found.length !== new Set(propertyIds).size) throw new FinanceError(404, "Property not found");
  if (sets.length !== new Set(portfolioIds).size) throw new FinanceError(404, "Portfolio not found");
}

/**
 * The owner sees everything. A portfolio manager who can assign sees only
 * officers and viewers, and only how they relate to the manager's own properties.
 */
export async function getTeam(companyId: string) {
  const context = staff();
  const [members, sets, inSets, assignments, leads, own, [settings]] = await Promise.all([
    db.select({ member: teamMembers, ...names }).from(teamMembers).innerJoin(users, eq(users.id, teamMembers.userId)).where(eq(teamMembers.companyId, companyId)).orderBy(asc(users.name)),
    db.select().from(portfolios).where(eq(portfolios.companyId, companyId)).orderBy(asc(portfolios.name)),
    db.select({ portfolioId: portfolioProperties.portfolioId, propertyId: portfolioProperties.propertyId }).from(portfolioProperties)
      .innerJoin(properties, and(eq(properties.id, portfolioProperties.propertyId), eq(properties.managerId, companyId))),
    db.select({ userId: teamAssignments.userId, portfolioId: teamAssignments.portfolioId, propertyId: teamAssignments.propertyId }).from(teamAssignments)
      .innerJoin(teamMembers, eq(teamMembers.userId, teamAssignments.userId)).where(eq(teamMembers.companyId, companyId)),
    db.select({ propertyId: propertyLeads.propertyId, userId: propertyLeads.userId }).from(propertyLeads)
      .innerJoin(teamAccess, and(eq(teamAccess.propertyId, propertyLeads.propertyId), eq(teamAccess.userId, propertyLeads.userId))).where(eq(teamAccess.companyId, companyId)),
    db.select({ id: properties.id, name: properties.name }).from(properties).where(eq(properties.managerId, companyId)).orderBy(asc(properties.name)),
    db.select().from(companySettings).where(eq(companySettings.companyId, companyId)),
  ]);
  const owned = new Set(own.map((property) => property.id));
  const people = members.map(({ member, ...person }) => {
    const mine = assignments.filter((row) => row.userId === person.id);
    const portfolioIds = mine.flatMap((row) => row.portfolioId ?? []);
    const direct = mine.flatMap((row) => (row.propertyId && owned.has(row.propertyId) ? [row.propertyId] : []));
    const viaPortfolio = inSets.filter((row) => portfolioIds.includes(row.portfolioId)).map((row) => row.propertyId);
    return {
      ...person, role: member.role, status: member.status, permissions: member.permissions, reports: member.reports, confirmLimit: member.confirmLimit,
      portfolioIds, propertyIds: direct, viaPortfolio: Array.from(new Set(viaPortfolio)),
    };
  });
  if (!context) {
    return {
      owner: true as const, members: people, properties: own, leads, copyAlerts: settings?.copyAlerts ?? true,
      portfolios: sets.map((set) => ({ id: set.id, name: set.name, propertyIds: inSets.filter((row) => row.portfolioId === set.id).map((row) => row.propertyId) })),
    };
  }
  const near = (ids: string[]) => ids.filter((id) => context.propertyIds.includes(id));
  return {
    owner: false as const, portfolios: [], copyAlerts: null,
    members: people.filter((person) => person.role !== "portfolio_manager" && person.status === "active")
      .map(({ id, name, email, role, status, propertyIds, viaPortfolio }) => ({ id, name, email, role, status, portfolioIds: [], propertyIds: near(propertyIds), viaPortfolio: near(viaPortfolio) })),
    properties: own.filter((property) => context.propertyIds.includes(property.id)),
    leads: leads.filter((row) => context.propertyIds.includes(row.propertyId)),
  };
}

export async function addMember(tx: Tx, companyId: string, userId: string, role: TeamRole, confirmLimit: string) {
  await tx.insert(teamMembers).values({ userId, companyId, role, ...ROLE_DEFAULTS[role], confirmLimit });
}

export type MemberChanges = { role?: TeamRole; permissions?: Permissions; reports?: Reports; confirmLimit?: string; status?: TeamMember["status"] };
export async function changeMember(companyId: string, userId: string, changes: MemberChanges) {
  await requireMember(db, companyId, userId);
  const [member] = await db.update(teamMembers).set(changes).where(eq(teamMembers.userId, userId)).returning();
  return member;
}

/** Replaces everything one person is given. Owner only. */
export async function setAssignments(companyId: string, userId: string, input: { portfolioIds: string[]; propertyIds: string[] }) {
  await db.transaction(async (tx) => {
    await tx.select().from(teamMembers).where(eq(teamMembers.userId, userId)).for("update");
    await requireMember(tx, companyId, userId);
    await requireOwned(tx, companyId, input.propertyIds, input.portfolioIds);
    await tx.delete(teamAssignments).where(eq(teamAssignments.userId, userId));
    const rows = [
      ...Array.from(new Set(input.portfolioIds)).map((portfolioId) => ({ userId, portfolioId })),
      ...Array.from(new Set(input.propertyIds)).map((propertyId) => ({ userId, propertyId })),
    ];
    if (rows.length) await tx.insert(teamAssignments).values(rows);
  });
}

/** One property on or off. A portfolio manager can do this for officers and viewers, within their own properties. */
export async function assignProperty(companyId: string, userId: string, propertyId: string, assigned: boolean) {
  const member = await requireMember(db, companyId, userId);
  if (staff() && (member.role === "portfolio_manager" || member.status !== "active")) throw new FinanceError(403, "You can only assign officers and viewers");
  await requireOwned(db, companyId, [propertyId]);
  if (assigned) {
    await db.insert(teamAssignments).values({ userId, propertyId }).onConflictDoNothing();
    return;
  }
  await db.delete(teamAssignments).where(and(eq(teamAssignments.userId, userId), eq(teamAssignments.propertyId, propertyId)));
  const [left] = await db.select().from(teamAccess).where(and(eq(teamAccess.userId, userId), eq(teamAccess.propertyId, propertyId)));
  if (left) throw new FinanceError(409, "They also have this property through a portfolio. The company owner can change that.");
}

export async function setLead(companyId: string, propertyId: string, userId: string | null) {
  await requireOwned(db, companyId, [propertyId]);
  if (!userId) {
    await db.delete(propertyLeads).where(eq(propertyLeads.propertyId, propertyId));
    return;
  }
  const [reach] = await db.select().from(teamAccess).where(and(eq(teamAccess.userId, userId), eq(teamAccess.propertyId, propertyId), eq(teamAccess.companyId, companyId)));
  if (!reach) throw new FinanceError(409, "Give this person the property first");
  await db.insert(propertyLeads).values({ propertyId, userId }).onConflictDoUpdate({ target: propertyLeads.propertyId, set: { userId } });
}

export async function savePortfolio(companyId: string, input: { name: string; propertyIds: string[] }, id?: string) {
  try {
    return await db.transaction(async (tx) => {
      await requireOwned(tx, companyId, input.propertyIds);
      const [portfolio] = id
        ? await tx.update(portfolios).set({ name: input.name }).where(and(eq(portfolios.id, id), eq(portfolios.companyId, companyId))).returning()
        : await tx.insert(portfolios).values({ companyId, name: input.name }).returning();
      if (!portfolio) throw new FinanceError(404, "Portfolio not found");
      await tx.delete(portfolioProperties).where(eq(portfolioProperties.portfolioId, portfolio.id));
      const ids = Array.from(new Set(input.propertyIds));
      if (ids.length) await tx.insert(portfolioProperties).values(ids.map((propertyId) => ({ portfolioId: portfolio.id, propertyId })));
      return portfolio;
    });
  } catch (error) {
    if (databaseError(error)?.constraint === "portfolios_name_uniq") throw new FinanceError(409, "You already have a portfolio with that name");
    throw error;
  }
}

export async function removePortfolio(companyId: string, id: string) {
  const [gone] = await db.delete(portfolios).where(and(eq(portfolios.id, id), eq(portfolios.companyId, companyId))).returning();
  if (!gone) throw new FinanceError(404, "Portfolio not found");
  return gone;
}

export const setCopyAlerts = (companyId: string, copyAlerts: boolean) =>
  db.insert(companySettings).values({ companyId, copyAlerts }).onConflictDoUpdate({ target: companySettings.companyId, set: { copyAlerts } });

/** Everything one person looks after moves to another, for leave or when someone goes. */
export async function handOver(companyId: string, fromId: string, toId: string) {
  if (fromId === toId) throw new FinanceError(400, "Choose two different people");
  return db.transaction(async (tx) => {
    await tx.select().from(teamMembers).where(inArray(teamMembers.userId, [fromId, toId])).orderBy(asc(teamMembers.userId)).for("update");
    await requireMember(tx, companyId, fromId);
    if ((await requireMember(tx, companyId, toId)).status !== "active") throw new FinanceError(409, "That person's access is paused. Turn it back on first.");
    const rows = await tx.delete(teamAssignments).where(eq(teamAssignments.userId, fromId)).returning();
    if (!rows.length) throw new FinanceError(409, "This person has nothing to hand over");
    await tx.insert(teamAssignments).values(rows.map(({ portfolioId, propertyId }) => ({ userId: toId, portfolioId, propertyId }))).onConflictDoNothing();
    await tx.update(propertyLeads).set({ userId: toId }).where(eq(propertyLeads.userId, fromId));
    return { moved: rows.length };
  });
}

// ------------------------------------------------------------
// Oversight
// ------------------------------------------------------------

/** What each person is carrying. A shared property counts for everyone who has it. */
export async function getWorkload(companyId: string) {
  const today = lagosDate();
  const [access, people, overdue, repairs, ending, [total]] = await Promise.all([
    db.select({ userId: teamAccess.userId, propertyId: teamAccess.propertyId }).from(teamAccess).where(eq(teamAccess.companyId, companyId)),
    db.select({ id: users.id, name: users.name, role: teamMembers.role }).from(teamMembers).innerJoin(users, eq(users.id, teamMembers.userId))
      .where(and(eq(teamMembers.companyId, companyId), eq(teamMembers.status, "active"))).orderBy(asc(users.name)),
    rentScheduleFor(eq(properties.managerId, companyId)),
    db.select({ propertyId: maintenanceRequests.propertyId }).from(maintenanceRequests).innerJoin(properties, eq(properties.id, maintenanceRequests.propertyId))
      .where(and(eq(properties.managerId, companyId), sql`${maintenanceRequests.status} NOT IN ('completed', 'closed')`)),
    db.select({ propertyId: leases.propertyId }).from(leases).innerJoin(properties, eq(properties.id, leases.propertyId))
      .where(and(eq(properties.managerId, companyId), inArray(leases.status, ["active", "notice_given"]), isNotNull(leases.endDate), lt(leases.endDate, new Date(`${addDays(today, 91)}T00:00:00Z`)))),
    db.select({ count: sql<number>`COUNT(*)::int` }).from(properties).where(eq(properties.managerId, companyId)),
  ]);
  const late = overdue.filter((row) => row.status === "overdue");
  const covered = new Set(access.map((row) => row.propertyId));
  const load = (has: (propertyId: string) => boolean) => ({
    overdueCount: late.filter((row) => has(row.propertyId)).length,
    overdueAmount: fromKobo(late.filter((row) => has(row.propertyId)).reduce((sum, row) => sum + toKobo(row.remaining), BigInt(0))),
    openRepairs: repairs.filter((row) => has(row.propertyId)).length,
    leasesEnding: ending.filter((row) => has(row.propertyId)).length,
  });
  return {
    people: people.map((person) => {
      const mine = new Set(access.filter((row) => row.userId === person.id).map((row) => row.propertyId));
      return { ...person, properties: mine.size, ...load((id) => mine.has(id)) };
    }),
    unassigned: { properties: total.count - covered.size, ...load((id) => !covered.has(id)) },
  };
}

export const PAGE = 50;
export async function getActivity(companyId: string, filter: { before?: number; actorId?: string; propertyId?: string }) {
  const rows = await db.select({
    id: activityLog.id, actorId: activityLog.actorId, actorName: activityLog.actorName, action: activityLog.action, detail: activityLog.detail, createdAt: activityLog.createdAt, propertyName: properties.name,
  }).from(activityLog).leftJoin(properties, eq(properties.id, activityLog.propertyId)).where(and(
    eq(activityLog.companyId, companyId), filter.before ? lt(activityLog.id, filter.before) : undefined,
    filter.actorId ? eq(activityLog.actorId, filter.actorId) : undefined, filter.propertyId ? eq(activityLog.propertyId, filter.propertyId) : undefined,
  )).orderBy(desc(activityLog.id)).limit(PAGE + 1);
  return { rows: rows.slice(0, PAGE), more: rows.length > PAGE };
}

