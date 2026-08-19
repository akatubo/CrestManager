import {
  users,
  properties,
  units,
  maintenanceRequests,
  payments,
  messages,
  notifications,
  type User,
  type InsertUser,
  type Property,
  type InsertProperty,
  type Unit,
  type InsertUnit,
  type MaintenanceRequest,
  type InsertMaintenanceRequest,
  type Payment,
  type InsertPayment,
  type Message,
  type InsertMessage,
  type Notification,
  type InsertNotification,
} from "@shared/schema";
import { db } from "./db";
import { eq, and, desc, count, isNull, sql } from "drizzle-orm";
import session from "express-session";
import connectPg from "connect-pg-simple";
import MemoryStore from "memorystore";
import { pool } from "./db";

const PostgresSessionStore = connectPg(session);
const MemorySessionStore = MemoryStore(session);

export interface IStorage {
  // User methods
  getUser(id: string): Promise<User | undefined>;
  getUserByEmail(email: string): Promise<User | undefined>;
  getUserByUsername(username: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;
  createTenantAndAssignUnit(input: {
    tenant: InsertUser;
    unitId: string;
    managerId: string;
    leaseStart: Date | null;
    leaseEnd: Date | null;
  }): Promise<User>;
  updateUser(id: string, updates: Partial<User>): Promise<User>;
  getTenants(): Promise<any[]>;
  getTenantsByManager(managerId: string): Promise<any[]>;

  // Property methods
  getProperties(): Promise<Property[]>;
  getPropertiesByOwner(ownerId: string): Promise<Property[]>;
  getPropertiesByManager(managerId: string): Promise<Property[]>;
  getProperty(id: string): Promise<Property | undefined>;
  createProperty(property: InsertProperty): Promise<Property>;
  updateProperty(id: string, updates: Partial<Property>): Promise<Property>;

  // Unit methods
  getUnits(): Promise<Unit[]>;
  getUnitsByProperty(propertyId: string): Promise<Unit[]>;
  getUnitByTenant(tenantId: string): Promise<Unit | undefined>;
  getUnit(id: string): Promise<Unit | undefined>;
  createUnit(unit: InsertUnit): Promise<Unit>;
  updateUnit(id: string, updates: Partial<Unit>): Promise<Unit>;

  // Maintenance methods
  getMaintenanceRequests(): Promise<MaintenanceRequest[]>;
  getMaintenanceRequestsByProperty(propertyId: string): Promise<MaintenanceRequest[]>;
  getMaintenanceRequestsByTenant(tenantId: string): Promise<MaintenanceRequest[]>;
  getMaintenanceRequestsByAssignee(assigneeId: string): Promise<MaintenanceRequest[]>;
  getMaintenanceRequest(id: string): Promise<MaintenanceRequest | undefined>;
  createMaintenanceRequest(request: InsertMaintenanceRequest): Promise<MaintenanceRequest>;
  updateMaintenanceRequest(id: string, updates: Partial<MaintenanceRequest>): Promise<MaintenanceRequest>;

  // Payment methods
  getPayments(): Promise<Payment[]>;
  getPaymentsByTenant(tenantId: string): Promise<Payment[]>;
  getPaymentsByUnit(unitId: string): Promise<Payment[]>;
  getPayment(id: string): Promise<Payment | undefined>;
  createPayment(payment: InsertPayment): Promise<Payment>;
  updatePayment(id: string, updates: Partial<Payment>): Promise<Payment>;

  // Message methods
  getMessages(): Promise<Message[]>;
  getMessagesByUser(userId: string): Promise<Message[]>;
  getMessage(id: string): Promise<Message | undefined>;
  createMessage(message: InsertMessage): Promise<Message>;
  updateMessage(id: string, updates: Partial<Message>): Promise<Message>;

  // Notification methods
  getNotifications(): Promise<Notification[]>;
  getNotificationsByUser(userId: string): Promise<Notification[]>;
  getNotification(id: string): Promise<Notification | undefined>;
  createNotification(notification: InsertNotification): Promise<Notification>;
  updateNotification(id: string, updates: Partial<Notification>): Promise<Notification>;

  // Dashboard stats
  getDashboardStats(userId: string, role: string): Promise<any>;

  sessionStore: session.Store;
}

export class DatabaseStorage implements IStorage {
  sessionStore: session.Store;

  constructor() {
    // Use memory store temporarily to avoid database session table conflicts
    this.sessionStore = new MemorySessionStore({ 
      checkPeriod: 86400000 // prune expired entries every 24h
    });
  }

  // User methods
  async getUser(id: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user || undefined;
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.email, email));
    return user || undefined;
  }

  async getUserByUsername(username: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.email, username));
    return user || undefined;
  }

  async createUser(insertUser: InsertUser): Promise<User> {
    const [user] = await db
      .insert(users)
      .values(insertUser)
      .returning();
    return user;
  }

  async createTenantAndAssignUnit(input: {
    tenant: InsertUser;
    unitId: string;
    managerId: string;
    leaseStart: Date | null;
    leaseEnd: Date | null;
  }): Promise<User> {
    return db.transaction(async (tx) => {
      const [availableUnit] = await tx
        .select({ id: units.id })
        .from(units)
        .innerJoin(properties, eq(units.propertyId, properties.id))
        .where(and(
          eq(units.id, input.unitId),
          eq(properties.managerId, input.managerId),
          eq(units.status, "vacant"),
          isNull(units.currentTenantId),
        ));

      if (!availableUnit) {
        throw new Error("UNIT_NOT_AVAILABLE");
      }

      const [tenant] = await tx
        .insert(users)
        .values(input.tenant)
        .returning();

      const [assignedUnit] = await tx
        .update(units)
        .set({
          currentTenantId: tenant.id,
          status: "occupied",
          leaseStart: input.leaseStart,
          leaseEnd: input.leaseEnd,
        })
        .where(and(
          eq(units.id, input.unitId),
          eq(units.status, "vacant"),
          isNull(units.currentTenantId),
        ))
        .returning({ id: units.id });

      if (!assignedUnit) {
        throw new Error("UNIT_NOT_AVAILABLE");
      }

      return tenant;
    });
  }

  async updateUser(id: string, updates: Partial<User>): Promise<User> {
    const [user] = await db
      .update(users)
      .set(updates)
      .where(eq(users.id, id))
      .returning();
    return user;
  }

  async getTenants(): Promise<any[]> {
    const tenants = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        phone: users.phone,
        role: users.role,
        profilePhotoUrl: users.profilePhotoUrl,
        createdAt: users.createdAt,
        lastLogin: users.lastLogin,
        unitId: units.id,
        unitNumber: units.unitNumber,
        floor: units.floor,
        type: units.type,
        status: units.status,
        rentAmount: units.rentAmount,
        leaseStart: units.leaseStart,
        leaseEnd: units.leaseEnd,
        propertyId: properties.id,
        propertyName: properties.name,
        propertyAddress: properties.address,
        propertyRegion: properties.region,
        managerId: properties.managerId,
      })
      .from(users)
      .leftJoin(units, eq(users.id, units.currentTenantId))
      .leftJoin(properties, eq(units.propertyId, properties.id))
      .where(eq(users.role, "tenant"))
      .orderBy(desc(users.createdAt));

    return tenants;
  }

  async getTenantsByManager(managerId: string): Promise<any[]> {
    const tenants = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        phone: users.phone,
        role: users.role,
        profilePhotoUrl: users.profilePhotoUrl,
        createdAt: users.createdAt,
        lastLogin: users.lastLogin,
        unitId: units.id,
        unitNumber: units.unitNumber,
        floor: units.floor,
        type: units.type,
        status: units.status,
        rentAmount: units.rentAmount,
        leaseStart: units.leaseStart,
        leaseEnd: units.leaseEnd,
        propertyId: properties.id,
        propertyName: properties.name,
        propertyAddress: properties.address,
        propertyRegion: properties.region,
        managerId: properties.managerId,
      })
      .from(users)
      .leftJoin(units, eq(users.id, units.currentTenantId))
      .leftJoin(properties, eq(units.propertyId, properties.id))
      .where(and(eq(users.role, "tenant"), eq(properties.managerId, managerId)))
      .orderBy(desc(users.createdAt));

    return tenants;
  }

  async getUsersByRole(role: string): Promise<User[]> {
    return await db
      .select()
      .from(users)
      .where(eq(users.role, role as any))
      .orderBy(users.name);
  }

  // Property methods
  async getProperties(): Promise<Property[]> {
    return await db.select().from(properties).orderBy(desc(properties.createdAt));
  }

  async getPropertiesByOwner(ownerId: string): Promise<Property[]> {
    return await db
      .select()
      .from(properties)
      .where(eq(properties.ownerId, ownerId))
      .orderBy(desc(properties.createdAt));
  }

  async getPropertiesByManager(managerId: string): Promise<Property[]> {
    return await db
      .select()
      .from(properties)
      .where(eq(properties.managerId, managerId))
      .orderBy(desc(properties.createdAt));
  }

  async getProperty(id: string): Promise<Property | undefined> {
    const [property] = await db.select().from(properties).where(eq(properties.id, id));
    return property || undefined;
  }

  async createProperty(property: InsertProperty): Promise<Property> {
    const [newProperty] = await db
      .insert(properties)
      .values(property)
      .returning();
    return newProperty;
  }

  async updateProperty(id: string, updates: Partial<Property>): Promise<Property> {
    const [property] = await db
      .update(properties)
      .set(updates)
      .where(eq(properties.id, id))
      .returning();
    return property;
  }

  // Unit methods
  async getUnits(): Promise<Unit[]> {
    return await db.select().from(units);
  }

  async getUnitsByProperty(propertyId: string): Promise<Unit[]> {
    return await db
      .select()
      .from(units)
      .where(eq(units.propertyId, propertyId));
  }

  async getUnitByTenant(tenantId: string): Promise<Unit | undefined> {
    const [unit] = await db
      .select()
      .from(units)
      .where(eq(units.currentTenantId, tenantId));
    return unit || undefined;
  }

  async getUnit(id: string): Promise<Unit | undefined> {
    const [unit] = await db.select().from(units).where(eq(units.id, id));
    return unit || undefined;
  }

  async createUnit(unit: InsertUnit): Promise<Unit> {
    const [newUnit] = await db
      .insert(units)
      .values(unit)
      .returning();
    return newUnit;
  }

  async updateUnit(id: string, updates: Partial<Unit>): Promise<Unit> {
    const [unit] = await db
      .update(units)
      .set(updates)
      .where(eq(units.id, id))
      .returning();
    return unit;
  }

  // Maintenance methods
  async getMaintenanceRequests(): Promise<MaintenanceRequest[]> {
    return await db
      .select()
      .from(maintenanceRequests)
      .orderBy(desc(maintenanceRequests.createdAt));
  }

  async getMaintenanceRequestsByProperty(propertyId: string): Promise<MaintenanceRequest[]> {
    return await db
      .select()
      .from(maintenanceRequests)
      .where(eq(maintenanceRequests.propertyId, propertyId))
      .orderBy(desc(maintenanceRequests.createdAt));
  }

  async getMaintenanceRequestsByTenant(tenantId: string): Promise<MaintenanceRequest[]> {
    return await db
      .select()
      .from(maintenanceRequests)
      .where(eq(maintenanceRequests.requestedBy, tenantId))
      .orderBy(desc(maintenanceRequests.createdAt));
  }

  async getMaintenanceRequestsByAssignee(assigneeId: string): Promise<MaintenanceRequest[]> {
    return await db
      .select()
      .from(maintenanceRequests)
      .where(eq(maintenanceRequests.assignedTo, assigneeId))
      .orderBy(desc(maintenanceRequests.createdAt));
  }

  async getMaintenanceRequestsByManager(managerId: string): Promise<MaintenanceRequest[]> {
    return await db
      .select({
        id: maintenanceRequests.id,
        unitId: maintenanceRequests.unitId,
        propertyId: maintenanceRequests.propertyId,
        requestedBy: maintenanceRequests.requestedBy,
        assignedTo: maintenanceRequests.assignedTo,
        title: maintenanceRequests.title,
        description: maintenanceRequests.description,
        category: maintenanceRequests.category,
        priority: maintenanceRequests.priority,
        status: maintenanceRequests.status,
        photos: maintenanceRequests.photos,
        location: maintenanceRequests.location,
        createdAt: maintenanceRequests.createdAt,
        closedAt: maintenanceRequests.closedAt,
      })
      .from(maintenanceRequests)
      .innerJoin(properties, eq(maintenanceRequests.propertyId, properties.id))
      .where(eq(properties.managerId, managerId))
      .orderBy(desc(maintenanceRequests.createdAt));
  }

  async getMaintenanceRequest(id: string): Promise<MaintenanceRequest | undefined> {
    const [request] = await db
      .select()
      .from(maintenanceRequests)
      .where(eq(maintenanceRequests.id, id));
    return request || undefined;
  }

  async createMaintenanceRequest(request: InsertMaintenanceRequest): Promise<MaintenanceRequest> {
    const [newRequest] = await db
      .insert(maintenanceRequests)
      .values(request)
      .returning();
    return newRequest;
  }

  async updateMaintenanceRequest(id: string, updates: Partial<MaintenanceRequest>): Promise<MaintenanceRequest> {
    const [request] = await db
      .update(maintenanceRequests)
      .set(updates)
      .where(eq(maintenanceRequests.id, id))
      .returning();
    return request;
  }

  // Payment methods
  async getPayments(): Promise<Payment[]> {
    return await db
      .select()
      .from(payments)
      .orderBy(desc(payments.paymentDate));
  }

  async getPaymentsByTenant(tenantId: string): Promise<Payment[]> {
    return await db
      .select()
      .from(payments)
      .where(eq(payments.tenantId, tenantId))
      .orderBy(desc(payments.paymentDate));
  }

  async getPaymentsByUnit(unitId: string): Promise<Payment[]> {
    return await db
      .select()
      .from(payments)
      .where(eq(payments.unitId, unitId))
      .orderBy(desc(payments.paymentDate));
  }

  async getPayment(id: string): Promise<Payment | undefined> {
    const [payment] = await db.select().from(payments).where(eq(payments.id, id));
    return payment || undefined;
  }

  async createPayment(payment: InsertPayment): Promise<Payment> {
    const [newPayment] = await db
      .insert(payments)
      .values(payment)
      .returning();
    return newPayment;
  }

  async updatePayment(id: string, updates: Partial<Payment>): Promise<Payment> {
    const [payment] = await db
      .update(payments)
      .set(updates)
      .where(eq(payments.id, id))
      .returning();
    return payment;
  }

  // Message methods
  async getMessages(): Promise<Message[]> {
    return await db
      .select()
      .from(messages)
      .orderBy(desc(messages.createdAt));
  }

  async getMessagesByUser(userId: string): Promise<Message[]> {
    return await db
      .select()
      .from(messages)
      .where(
        sql`${messages.senderId} = ${userId} OR ${messages.receiverId} = ${userId}`
      )
      .orderBy(desc(messages.createdAt));
  }

  async getMessage(id: string): Promise<Message | undefined> {
    const [message] = await db.select().from(messages).where(eq(messages.id, id));
    return message || undefined;
  }

  async createMessage(message: InsertMessage): Promise<Message> {
    const [newMessage] = await db
      .insert(messages)
      .values(message)
      .returning();
    return newMessage;
  }

  async updateMessage(id: string, updates: Partial<Message>): Promise<Message> {
    const [message] = await db
      .update(messages)
      .set(updates)
      .where(eq(messages.id, id))
      .returning();
    return message;
  }

  // Notification methods
  async getNotifications(): Promise<Notification[]> {
    return await db
      .select()
      .from(notifications)
      .orderBy(desc(notifications.createdAt));
  }

  async getNotificationsByUser(userId: string): Promise<Notification[]> {
    return await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, userId))
      .orderBy(desc(notifications.createdAt));
  }

  async getNotification(id: string): Promise<Notification | undefined> {
    const [notification] = await db
      .select()
      .from(notifications)
      .where(eq(notifications.id, id));
    return notification || undefined;
  }

  async createNotification(notification: InsertNotification): Promise<Notification> {
    const [newNotification] = await db
      .insert(notifications)
      .values(notification)
      .returning();
    return newNotification;
  }

  async updateNotification(id: string, updates: Partial<Notification>): Promise<Notification> {
    const [notification] = await db
      .update(notifications)
      .set(updates)
      .where(eq(notifications.id, id))
      .returning();
    return notification;
  }

  // Dashboard stats
  async getDashboardStats(userId: string, role: string): Promise<any> {
    switch (role) {
      case "property_manager":
        const [totalProperties] = await db
          .select({ count: count(properties.id) })
          .from(properties)
          .where(eq(properties.managerId, userId));

        const [occupiedUnits] = await db
          .select({ count: count(units.id) })
          .from(units)
          .innerJoin(properties, eq(units.propertyId, properties.id))
          .where(and(eq(properties.managerId, userId), eq(units.status, "occupied")));

        const [pendingRequests] = await db
          .select({ count: count(maintenanceRequests.id) })
          .from(maintenanceRequests)
          .innerJoin(properties, eq(maintenanceRequests.propertyId, properties.id))
          .where(and(eq(properties.managerId, userId), eq(maintenanceRequests.status, "open")));

        return {
          totalProperties: totalProperties.count,
          occupiedUnits: occupiedUnits.count,
          pendingRequests: pendingRequests.count,
        };

      case "tenant":
        const tenantUnit = await db
          .select()
          .from(units)
          .where(eq(units.currentTenantId, userId))
          .limit(1);

        if (tenantUnit.length === 0) return null;

        const [lastPayment] = await db
          .select()
          .from(payments)
          .where(eq(payments.tenantId, userId))
          .orderBy(desc(payments.paymentDate))
          .limit(1);

        return {
          unit: tenantUnit[0],
          lastPayment,
        };

      case "landlord":
        const [ownedProperties] = await db
          .select({ count: count(properties.id) })
          .from(properties)
          .where(eq(properties.ownerId, userId));

        const totalUnitsQuery = await db
          .select({ count: count(units.id) })
          .from(units)
          .innerJoin(properties, eq(units.propertyId, properties.id))
          .where(eq(properties.ownerId, userId));

        const occupiedUnitsQuery = await db
          .select({ count: count(units.id) })
          .from(units)
          .innerJoin(properties, eq(units.propertyId, properties.id))
          .where(and(eq(properties.ownerId, userId), eq(units.status, "occupied")));

        return {
          totalProperties: ownedProperties.count,
          totalUnits: totalUnitsQuery[0].count,
          occupiedUnits: occupiedUnitsQuery[0].count,
          occupancyRate: totalUnitsQuery[0].count > 0 
            ? Math.round((occupiedUnitsQuery[0].count / totalUnitsQuery[0].count) * 100)
            : 0,
        };

      case "maintenance_staff":
        const [assignedToday] = await db
          .select({ count: count(maintenanceRequests.id) })
          .from(maintenanceRequests)
          .where(and(
            eq(maintenanceRequests.assignedTo, userId),
            sql`DATE(${maintenanceRequests.createdAt}) = CURRENT_DATE`
          ));

        const [inProgress] = await db
          .select({ count: count(maintenanceRequests.id) })
          .from(maintenanceRequests)
          .where(and(
            eq(maintenanceRequests.assignedTo, userId),
            eq(maintenanceRequests.status, "in_progress")
          ));

        const [urgent] = await db
          .select({ count: count(maintenanceRequests.id) })
          .from(maintenanceRequests)
          .where(and(
            eq(maintenanceRequests.assignedTo, userId),
            eq(maintenanceRequests.priority, "high"),
            eq(maintenanceRequests.status, "open")
          ));

        return {
          assignedToday: assignedToday.count,
          inProgress: inProgress.count,
          urgent: urgent.count,
        };

      default:
        return {};
    }
  }
}

export const storage = new DatabaseStorage();
