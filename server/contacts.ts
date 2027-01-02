import { and, asc, eq, inArray, ne } from "drizzle-orm";
import { db } from "./db.js";
import { maintenanceRequests, properties, propertyStaffAssignments, teamMembers, units, users, type User } from "../shared/schema.js";
import { activeMember, leadOf, loadStaff } from "./team.js";
import { unitName } from "../shared/places.js";

type Person = { id: string; role: string };
export type Contact = { id: string; name: string; about: string };

const tenantPlaces = (tenantId: string) => db.select({ id: units.propertyId }).from(units).where(eq(units.currentTenantId, tenantId));

/** Staff write under their own name, to people on their own properties and to their own company. */
async function staffCanReach(staffId: string, other: Person): Promise<boolean> {
  const loaded = await loadStaff({ id: staffId, name: "" });
  if (!loaded) return false;
  const { companyId, permissions, propertyIds } = loaded.context;
  const mine = (ids: { id: string }[]) => ids.some(({ id }) => propertyIds.includes(id));
  switch (other.role) {
    case "property_manager": return other.id === companyId;
    case "portfolio_staff": return (await activeMember(other.id))?.companyId === companyId;
    case "tenant": return permissions.message_tenants && mine(await tenantPlaces(other.id));
    case "landlord": return permissions.message_landlords && mine(await db.select({ id: properties.id }).from(properties).where(eq(properties.ownerId, other.id)));
    case "maintenance_staff": return permissions.maintenance && mine([
      ...await db.select({ id: propertyStaffAssignments.propertyId }).from(propertyStaffAssignments).where(eq(propertyStaffAssignments.staffId, other.id)),
      ...await db.select({ id: maintenanceRequests.propertyId }).from(maintenanceRequests).where(eq(maintenanceRequests.assignedTo, other.id)),
    ]);
    default: return false;
  }
}

/** Anyone a staff member may write to may also write back. */
export async function canMessageStaff(sender: Person, receiver: Person): Promise<boolean> {
  return sender.role === "portfolio_staff" ? staffCanReach(sender.id, receiver) : staffCanReach(receiver.id, sender);
}

/** People this user can start a conversation with. */
export async function contactsFor(user: User): Promise<Contact[]> {
  if (user.role === "tenant") {
    const [home] = await tenantPlaces(user.id);
    const [property] = home ? await db.select({ id: properties.id, managerId: properties.managerId, managerName: users.name }).from(properties)
      .leftJoin(users, eq(users.id, properties.managerId)).where(eq(properties.id, home.id)) : [];
    if (!property?.managerId) return [];
    const lead = await leadOf(property.id);
    return lead?.member.permissions.message_tenants
      ? [{ id: lead.member.userId, name: lead.name, about: property.managerName ?? "" }]
      : [{ id: property.managerId, name: property.managerName ?? "Property manager", about: "Property manager" }];
  }
  if (user.role === "landlord") {
    // Whoever looks after each of their properties, and the company itself.
    const rows = await db.select({ id: properties.id, name: properties.name, managerId: users.id, managerName: users.name }).from(properties)
      .innerJoin(users, eq(users.id, properties.managerId)).where(and(eq(properties.ownerId, user.id), ne(properties.managerId, user.id))).orderBy(asc(properties.name));
    const people = new Map<string, Contact>();
    for (const row of rows) {
      const lead = await leadOf(row.id);
      if (lead?.member.permissions.message_landlords && !people.has(lead.member.userId)) people.set(lead.member.userId, { id: lead.member.userId, name: lead.name, about: `${row.managerName}, for ${row.name}` });
      if (!people.has(row.managerId)) people.set(row.managerId, { id: row.managerId, name: row.managerName, about: "Property manager" });
    }
    return Array.from(people.values());
  }
  if (user.role !== "portfolio_staff" && user.role !== "property_manager") return [];
  const loaded = user.role === "portfolio_staff" ? await loadStaff(user) : undefined;
  if (user.role === "portfolio_staff" && !loaded) return [];
  const companyId = loaded?.context.companyId ?? user.id, can = loaded?.context.permissions, reach = loaded?.context.propertyIds;
  const scope = and(eq(properties.managerId, companyId), reach && (reach.length ? inArray(properties.id, reach) : eq(properties.id, "")));
  const [team, tenants, landlords] = await Promise.all([
    db.select({ id: users.id, name: users.name }).from(teamMembers).innerJoin(users, eq(users.id, teamMembers.userId))
      .where(and(eq(teamMembers.companyId, companyId), eq(teamMembers.status, "active"), ne(users.id, user.id))).orderBy(asc(users.name)),
    can && !can.message_tenants ? [] : db.select({ id: users.id, name: users.name, unit: units.unitNumber, property: properties.name }).from(units)
      .innerJoin(users, eq(users.id, units.currentTenantId)).innerJoin(properties, eq(properties.id, units.propertyId)).where(scope).orderBy(asc(users.name)),
    can && !can.message_landlords ? [] : db.selectDistinct({ id: users.id, name: users.name }).from(properties).innerJoin(users, eq(users.id, properties.ownerId)).where(scope).orderBy(asc(users.name)),
  ]);
  return [
    ...(loaded ? [{ id: companyId, name: loaded.company.name, about: "Your company" }] : []),
    ...team.map((person) => ({ ...person, about: "Team" })),
    ...tenants.map(({ unit, property, ...person }) => ({ ...person, about: `Tenant, ${unitName(unit)}, ${property}` })),
    ...landlords.map((person) => ({ ...person, about: "Landlord" })),
  ];
}
