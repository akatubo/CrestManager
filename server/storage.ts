import {
  users,
  properties,
  units,
  maintenanceRequests,
  payments,
  messages,
  notifications,
  leases,
  expenses,
  tenancy,
  propertyStaffAssignments,
  kycDocuments,
  passwordResetTokens,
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
  type Lease,
  type InsertLease,
  type UpdateLease,
  type Expense,
  type InsertExpense,
  type FinancialSummary,
  type FinancialTotals,
  type FinancialOccupancy,
  type PropertyFinancialRow,
  type FinancialPeriodLabel,
  type FinancialActivityItem,
  type PropertyStaffAssignment,
} from "../shared/schema.js";
import { db } from "./db.js";
import { eq, and, desc, count, sql, inArray, ne, isNull, gt } from "drizzle-orm";
import session from "express-session";
import connectPg from "connect-pg-simple";
import { pool } from "./db.js";

const PostgresSessionStore = connectPg(session);

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

export interface IStorage {
  // User methods
  getUser(id: string): Promise<User | undefined>;
  getUserByEmail(email: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;
  updateUser(id: string, updates: Partial<User>): Promise<User>;
  /** Store the user's identity document and mark their verification pending. */
  submitKycDocument(userId: string, data: Buffer, contentType: string): Promise<User | undefined>;
  getKycDocument(userId: string): Promise<{ data: Buffer; contentType: string } | undefined>;
  /** Is this stored path an identity document from before private storage? */
  isLegacyKycPath(path: string): Promise<boolean>;
  createPasswordResetToken(userId: string, tokenHash: string, expiresAt: Date): Promise<void>;
  /** Spend a valid token and set the password; undefined if invalid, used or expired. */
  resetPasswordWithToken(tokenHash: string, passwordHash: string): Promise<User | undefined>;
  /** Sign a user out everywhere, optionally keeping one session. */
  destroyUserSessions(userId: string, exceptSessionId?: string): Promise<void>;
  getTenants(): Promise<any[]>;
  getTenantsByManager(managerId: string): Promise<any[]>;
  getTenantsByOwner(ownerId: string): Promise<any[]>;
  getTenantsInvitedBy(inviterId: string): Promise<any[]>;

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
  getUnit(id: string): Promise<Unit | undefined>;
  createUnit(unit: InsertUnit): Promise<Unit>;
  updateUnit(id: string, updates: Partial<Unit>): Promise<Unit>;

  // Lease methods
  getLeases(): Promise<Lease[]>;
  getLeasesByProperty(propertyId: string): Promise<Lease[]>;
  getLeasesByTenant(tenantId: string): Promise<Lease[]>;
  getLeasesByUnit(unitId: string): Promise<Lease[]>;
  getLease(id: string): Promise<Lease | undefined>;
  createLease(lease: InsertLease): Promise<Lease>;
  /** Atomically create a draft lease and activate it with its unit assignment. */
  createAndActivateLease(lease: InsertLease, updates: UpdateLease, targetStatus: "active" | "notice_given"): Promise<Lease>;
  updateLease(id: string, updates: UpdateLease): Promise<Lease>;
  getLeasesByOwner(ownerId: string): Promise<Lease[]>;
  getLeasesByManager(managerId: string): Promise<Lease[]>;
  /** Non-terminal (active/notice_given) leases currently occupying a unit. */
  getBlockingLeasesForUnit(unitId: string, excludeLeaseId?: string): Promise<Lease[]>;
  /** Atomically activate (or move to notice_given) a lease and synchronize the unit assignment. */
  activateLease(leaseId: string, updates: UpdateLease, targetStatus?: "active" | "notice_given"): Promise<Lease>;
  /** Atomically apply a terminal transition and release the unit if appropriate. */
  transitionLease(leaseId: string, updates: UpdateLease): Promise<Lease>;
  /** Atomically create a tenant, optionally assign a unit, and create a required lease. */
  createTenantWithLease(input: {
    tenant: InsertUser;
    unitId?: string;
    lease?: InsertLease;
    unitLeaseStart?: Date | null;
    unitLeaseEnd?: Date | null;
  }): Promise<{ user: User; unit: Unit | null; lease: Lease | null }>;

  // Expense methods
  getExpenses(): Promise<Expense[]>;
  getExpensesByProperty(propertyId: string): Promise<Expense[]>;
  getExpensesByOwner(ownerId: string): Promise<Expense[]>;
  getExpensesByManager(managerId: string): Promise<Expense[]>;
  getExpense(id: string): Promise<Expense | undefined>;
  createExpense(expense: InsertExpense): Promise<Expense>;
  updateExpense(id: string, updates: Partial<Expense>): Promise<Expense>;

  // Maintenance methods
  getMaintenanceRequests(): Promise<MaintenanceRequest[]>;
  getMaintenanceRequestsByProperty(propertyId: string): Promise<MaintenanceRequest[]>;
  getMaintenanceRequestsByTenant(tenantId: string): Promise<MaintenanceRequest[]>;
  getMaintenanceRequestsByAssignee(assigneeId: string): Promise<MaintenanceRequest[]>;
  getMaintenanceRequestsByManager(managerId: string): Promise<MaintenanceRequest[]>;
  getMaintenanceRequestsByOwner(ownerId: string): Promise<MaintenanceRequest[]>;
  getMaintenanceRequest(id: string): Promise<MaintenanceRequest | undefined>;
  createMaintenanceRequest(request: InsertMaintenanceRequest): Promise<MaintenanceRequest>;
  updateMaintenanceRequest(id: string, updates: Partial<MaintenanceRequest>): Promise<MaintenanceRequest>;

  // Property ↔ maintenance-staff association methods
  getMaintenanceStaffByProperty(propertyId: string): Promise<User[]>;
  isStaffAssignedToProperty(propertyId: string, staffId: string): Promise<boolean>;
  isStaffAssignedToAnyProperty(propertyIds: string[], staffId: string): Promise<boolean>;
  createPropertyStaffAssignment(
    propertyId: string,
    staffId: string,
    assignedBy: string | null,
  ): Promise<PropertyStaffAssignment>;
  getPendingKycStaffForProperties(propertyIds: string[]): Promise<User[]>;

  // Payment methods
  getPayments(): Promise<Payment[]>;
  getPaymentsByTenant(tenantId: string): Promise<Payment[]>;
  getPaymentsByUnit(unitId: string): Promise<Payment[]>;
  getPaymentsByOwner(ownerId: string): Promise<Payment[]>;
  getPaymentsByManager(managerId: string): Promise<Payment[]>;
  getPayment(id: string): Promise<Payment | undefined>;
  createPayment(payment: InsertPayment): Promise<Payment>;
  updatePayment(id: string, updates: Partial<Payment>): Promise<Payment>;
  /** Update only while still pending; undefined if someone else decided it first. */
  updatePendingPayment(id: string, updates: Partial<Payment>): Promise<Payment | undefined>;
  /** Existing non-failed payment for the same tenant/unit/period (duplicate guard). */
  findDuplicatePayment(tenantId: string, unitId: string, period: string): Promise<Payment | undefined>;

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

  // Financial summary
  getFinancialSummary(userId: string, role: string, period?: string): Promise<FinancialSummary>;

  sessionStore: session.Store;
}

export class DatabaseStorage implements IStorage {
  sessionStore: session.Store;

  constructor() {
    this.sessionStore = new PostgresSessionStore({
      pool,
      createTableIfMissing: true,
    });
  }

  // ------------------------------------------------------------
  // User methods
  // ------------------------------------------------------------

  async getUser(id: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user || undefined;
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(sql`lower(${users.email}) = ${normalizeEmail(email)}`);
    return user || undefined;
  }

  async createUser(insertUser: InsertUser): Promise<User> {
    const [user] = await db.insert(users).values({ ...insertUser, email: normalizeEmail(insertUser.email) }).returning();
    return user;
  }

  async updateUser(id: string, updates: Partial<User>): Promise<User> {
    const [user] = await db
      .update(users)
      .set(updates)
      .where(eq(users.id, id))
      .returning();
    return user;
  }

  async submitKycDocument(userId: string, data: Buffer, contentType: string): Promise<User | undefined> {
    return await db.transaction(async (tx) => {
      // Conditional, so a double submit or an approval in flight can't be overwritten.
      const [user] = await tx
        .update(users)
        .set({
          kycStatus: "pending",
          kycDocumentUrl: `/api/kyc/${userId}/document`,
          kycSubmittedAt: new Date(),
          kycRejectionReason: null,
        })
        .where(and(eq(users.id, userId), inArray(users.kycStatus, ["not_submitted", "rejected"])))
        .returning();
      if (!user) return undefined;
      await tx
        .insert(kycDocuments)
        .values({ userId, data, contentType })
        .onConflictDoUpdate({ target: kycDocuments.userId, set: { data, contentType, createdAt: new Date() } });
      return user;
    });
  }

  async getKycDocument(userId: string): Promise<{ data: Buffer; contentType: string } | undefined> {
    const [row] = await db
      .select({ data: kycDocuments.data, contentType: kycDocuments.contentType })
      .from(kycDocuments)
      .where(eq(kycDocuments.userId, userId));
    return row || undefined;
  }

  async isLegacyKycPath(path: string): Promise<boolean> {
    const [row] = await db.select({ id: users.id }).from(users).where(eq(users.kycDocumentUrl, path)).limit(1);
    return !!row;
  }

  async createPasswordResetToken(userId: string, tokenHash: string, expiresAt: Date): Promise<void> {
    await db.insert(passwordResetTokens).values({ userId, tokenHash, expiresAt });
  }

  async resetPasswordWithToken(tokenHash: string, passwordHash: string): Promise<User | undefined> {
    return await db.transaction(async (tx) => {
      const [token] = await tx
        .update(passwordResetTokens)
        .set({ usedAt: new Date() })
        .where(
          and(
            eq(passwordResetTokens.tokenHash, tokenHash),
            isNull(passwordResetTokens.usedAt),
            gt(passwordResetTokens.expiresAt, new Date()),
          ),
        )
        .returning();
      if (!token) return undefined;
      const [user] = await tx
        .update(users)
        .set({ password: passwordHash })
        .where(eq(users.id, token.userId))
        .returning();
      // Any other outstanding links for this account stop working too.
      await tx.delete(passwordResetTokens).where(eq(passwordResetTokens.userId, token.userId));
      return user;
    });
  }

  async destroyUserSessions(userId: string, exceptSessionId?: string): Promise<void> {
    await pool.query(
      `DELETE FROM session WHERE sess->'passport'->>'user' = $1 AND sid IS DISTINCT FROM $2`,
      [userId, exceptSessionId ?? null],
    );
  }

  private tenantSelectShape() {
    return {
      id: users.id,
      name: users.name,
      email: users.email,
      phone: users.phone,
      role: users.role,
      profilePhotoUrl: users.profilePhotoUrl,
      createdAt: users.createdAt,
      lastLogin: users.lastLogin,
      kycStatus: users.kycStatus,
      kycDocumentUrl: users.kycDocumentUrl,
      kycRejectionReason: users.kycRejectionReason,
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
      ownerId: properties.ownerId,
      // FIX (8): current active/notice lease id for this tenant on their unit.
      // Correlated subquery (LIMIT 1) avoids duplicate tenant rows and only
      // considers the occupying (active/notice_given) lease.
      leaseId: sql<string | null>`(
        SELECT l.id FROM ${leases} l
         WHERE l.tenant_id = ${users.id}
           AND l.unit_id = ${units.id}
           AND l.status IN ('active', 'notice_given')
         ORDER BY l.created_at DESC
         LIMIT 1
      )`.as("lease_id"),
    };
  }

  async getTenants(): Promise<any[]> {
    return await db
      .select(this.tenantSelectShape())
      .from(users)
      .leftJoin(units, eq(users.id, units.currentTenantId))
      .leftJoin(properties, eq(units.propertyId, properties.id))
      .where(eq(users.role, "tenant"))
      .orderBy(desc(users.createdAt));
  }

  async getTenantsByManager(managerId: string): Promise<any[]> {
    return await db
      .select(this.tenantSelectShape())
      .from(users)
      .leftJoin(units, eq(users.id, units.currentTenantId))
      .leftJoin(properties, eq(units.propertyId, properties.id))
      .where(and(eq(users.role, "tenant"), eq(properties.managerId, managerId)))
      .orderBy(desc(users.createdAt));
  }

  async getTenantsByOwner(ownerId: string): Promise<any[]> {
    return await db
      .select(this.tenantSelectShape())
      .from(users)
      .leftJoin(units, eq(users.id, units.currentTenantId))
      .leftJoin(properties, eq(units.propertyId, properties.id))
      .where(and(eq(users.role, "tenant"), eq(properties.ownerId, ownerId)))
      .orderBy(desc(users.createdAt));
  }

  /**
   * Tenants invited by this manager/landlord, regardless of unit assignment.
   * Needed alongside getTenantsByManager/Owner because a tenant invited but
   * not yet assigned a unit has no property association to scope through.
   */
  async getTenantsInvitedBy(inviterId: string): Promise<any[]> {
    return await db
      .select(this.tenantSelectShape())
      .from(users)
      .leftJoin(units, eq(users.id, units.currentTenantId))
      .leftJoin(properties, eq(units.propertyId, properties.id))
      .where(and(eq(users.role, "tenant"), eq(users.invitedBy, inviterId)))
      .orderBy(desc(users.createdAt));
  }

  // ------------------------------------------------------------
  // Property methods
  // ------------------------------------------------------------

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
    const [newProperty] = await db.insert(properties).values(property).returning();
    return newProperty;
  }

  async updateProperty(id: string, updates: Partial<Property>): Promise<Property> {
    const [property] = await db
      .update(properties)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(properties.id, id))
      .returning();
    return property;
  }

  // ------------------------------------------------------------
  // Unit methods
  // ------------------------------------------------------------

  async getUnits(): Promise<Unit[]> {
    return await db.select().from(units);
  }

  async getUnitsByProperty(propertyId: string): Promise<Unit[]> {
    return await db.select().from(units).where(eq(units.propertyId, propertyId));
  }

  async getUnit(id: string): Promise<Unit | undefined> {
    const [unit] = await db.select().from(units).where(eq(units.id, id));
    return unit || undefined;
  }

  async createUnit(unit: InsertUnit): Promise<Unit> {
    const [newUnit] = await db.insert(units).values(unit).returning();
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

  // ------------------------------------------------------------
  // Lease methods
  // ------------------------------------------------------------

  async getLeases(): Promise<Lease[]> {
    return await db.select().from(leases).orderBy(desc(leases.createdAt));
  }

  async getLeasesByProperty(propertyId: string): Promise<Lease[]> {
    return await db
      .select()
      .from(leases)
      .where(eq(leases.propertyId, propertyId))
      .orderBy(desc(leases.createdAt));
  }

  async getLeasesByTenant(tenantId: string): Promise<Lease[]> {
    return await db
      .select()
      .from(leases)
      .where(eq(leases.tenantId, tenantId))
      .orderBy(desc(leases.createdAt));
  }

  async getLeasesByUnit(unitId: string): Promise<Lease[]> {
    return await db
      .select()
      .from(leases)
      .where(eq(leases.unitId, unitId))
      .orderBy(desc(leases.createdAt));
  }

  async getLease(id: string): Promise<Lease | undefined> {
    const [lease] = await db.select().from(leases).where(eq(leases.id, id));
    return lease || undefined;
  }

  async createLease(lease: InsertLease): Promise<Lease> {
    const [newLease] = await db.insert(leases).values(lease).returning();
    return newLease;
  }

  async createAndActivateLease(
    leaseInput: InsertLease,
    updates: UpdateLease,
    targetStatus: "active" | "notice_given",
  ): Promise<Lease> {
    return await db.transaction(async (tx) => {
      const [unit] = await tx
        .select()
        .from(units)
        .where(eq(units.id, leaseInput.unitId))
        .for("update");
      if (!unit) throw new Error("Unit not found");

      const isVacant = unit.status === "vacant" && !unit.currentTenantId;
      const isConsistentAssignment =
        unit.status === "occupied" && unit.currentTenantId === leaseInput.tenantId;
      if (!isVacant && !isConsistentAssignment) {
        throw new Error("Unit is occupied by another tenant or unavailable");
      }

      const blocking = await tx
        .select({ id: leases.id })
        .from(leases)
        .where(
          and(
            eq(leases.unitId, leaseInput.unitId),
            inArray(leases.status, ["active", "notice_given"] as any),
          ),
        );
      if (blocking.length > 0) {
        throw new Error("Unit already has an active or notice-period lease");
      }

      // Lock the unit before inserting the draft so concurrent assignments
      // serialize on one row instead of deadlocking while upgrading the
      // foreign-key lock acquired by the insert.
      const [created] = await tx.insert(leases).values(leaseInput).returning();
      const [activated] = await tx
        .update(leases)
        .set({ ...updates, status: targetStatus, updatedAt: new Date() } as any)
        .where(eq(leases.id, created.id))
        .returning();
      await tx
        .update(units)
        .set({
          currentTenantId: activated.tenantId,
          status: "occupied",
          leaseStart: activated.startDate,
          leaseEnd: activated.endDate ?? null,
        })
        .where(eq(units.id, activated.unitId));
      return activated;
    });
  }

  async updateLease(id: string, updates: UpdateLease): Promise<Lease> {
    const [lease] = await db
      .update(leases)
      .set({ ...updates, updatedAt: new Date() } as any)
      .where(eq(leases.id, id))
      .returning();
    return lease;
  }

  async getLeasesByOwner(ownerId: string): Promise<Lease[]> {
    return await db
      .select({
        id: leases.id,
        unitId: leases.unitId,
        tenantId: leases.tenantId,
        propertyId: leases.propertyId,
        startDate: leases.startDate,
        endDate: leases.endDate,
        rentAmount: leases.rentAmount,
        depositAmount: leases.depositAmount,
        status: leases.status,
        signedAt: leases.signedAt,
        noticeGivenAt: leases.noticeGivenAt,
        terminatedAt: leases.terminatedAt,
        terminationReason: leases.terminationReason,
        renewalOfLeaseId: leases.renewalOfLeaseId,
        notes: leases.notes,
        createdAt: leases.createdAt,
        updatedAt: leases.updatedAt,
        createdBy: leases.createdBy,
      })
      .from(leases)
      .innerJoin(properties, eq(leases.propertyId, properties.id))
      .where(eq(properties.ownerId, ownerId))
      .orderBy(desc(leases.createdAt));
  }

  async getLeasesByManager(managerId: string): Promise<Lease[]> {
    return await db
      .select({
        id: leases.id,
        unitId: leases.unitId,
        tenantId: leases.tenantId,
        propertyId: leases.propertyId,
        startDate: leases.startDate,
        endDate: leases.endDate,
        rentAmount: leases.rentAmount,
        depositAmount: leases.depositAmount,
        status: leases.status,
        signedAt: leases.signedAt,
        noticeGivenAt: leases.noticeGivenAt,
        terminatedAt: leases.terminatedAt,
        terminationReason: leases.terminationReason,
        renewalOfLeaseId: leases.renewalOfLeaseId,
        notes: leases.notes,
        createdAt: leases.createdAt,
        updatedAt: leases.updatedAt,
        createdBy: leases.createdBy,
      })
      .from(leases)
      .innerJoin(properties, eq(leases.propertyId, properties.id))
      .where(eq(properties.managerId, managerId))
      .orderBy(desc(leases.createdAt));
  }

  async getBlockingLeasesForUnit(unitId: string, excludeLeaseId?: string): Promise<Lease[]> {
    const rows = await db
      .select()
      .from(leases)
      .where(
        and(
          eq(leases.unitId, unitId),
          inArray(leases.status, ["active", "notice_given"] as any),
        ),
      );
    return excludeLeaseId ? rows.filter((l) => l.id !== excludeLeaseId) : rows;
  }

  async activateLease(
    leaseId: string,
    updates: UpdateLease,
    targetStatus: "active" | "notice_given" = "active",
  ): Promise<Lease> {
    return await db.transaction(async (tx) => {
      // Read the lease first so we know its unit for the in-transaction race check.
      const [existing] = await tx.select().from(leases).where(eq(leases.id, leaseId));
      if (!existing) throw new Error("Lease not found");

      const [unit] = await tx
        .select()
        .from(units)
        .where(eq(units.id, existing.unitId))
        .for("update");
      if (!unit) throw new Error("Unit not found");

      const isVacant = unit.status === "vacant" && !unit.currentTenantId;
      const isConsistentAssignment =
        unit.status === "occupied" && unit.currentTenantId === existing.tenantId;
      if (!isVacant && !isConsistentAssignment) {
        throw new Error("Unit is occupied by another tenant or unavailable");
      }

      // Re-check blocking active/notice leases INSIDE the transaction (excluding
      // this lease itself) to reduce the race window between the route check and
      // the write.
      const blocking = await tx
        .select({ id: leases.id })
        .from(leases)
        .where(
          and(
            eq(leases.unitId, existing.unitId),
            inArray(leases.status, ["active", "notice_given"] as any),
            ne(leases.id, leaseId),
          ),
        );
      if (blocking.length > 0) {
        throw new Error("Unit already has an active or notice-period lease");
      }

      const [lease] = await tx
        .update(leases)
        .set({ ...updates, status: targetStatus, updatedAt: new Date() } as any)
        .where(eq(leases.id, leaseId))
        .returning();
      if (!lease) throw new Error("Lease not found");

      // Synchronize unit assignment atomically (both active and notice_given
      // keep the unit occupied by this tenant).
      await tx
        .update(units)
        .set({
          currentTenantId: lease.tenantId,
          status: "occupied",
          leaseStart: lease.startDate,
          leaseEnd: lease.endDate ?? null,
        })
        .where(eq(units.id, lease.unitId));

      return lease;
    });
  }

  async transitionLease(leaseId: string, updates: UpdateLease): Promise<Lease> {
    return await db.transaction(async (tx) => {
      const [lease] = await tx
        .update(leases)
        .set({ ...updates, updatedAt: new Date() } as any)
        .where(eq(leases.id, leaseId))
        .returning();
      if (!lease) throw new Error("Lease not found");

      // On terminal transitions, release the unit if this lease is the occupant
      // AND no other active/notice-period lease (e.g. a renewal) has since taken
      // over the unit — otherwise we'd wrongly vacate a currently-housed tenant.
      if (lease.status === "terminated" || lease.status === "expired") {
        const [unit] = await tx.select().from(units).where(eq(units.id, lease.unitId));
        if (unit && unit.currentTenantId === lease.tenantId) {
          const [stillOccupied] = await tx
            .select()
            .from(leases)
            .where(
              and(
                eq(leases.unitId, lease.unitId),
                inArray(leases.status, ["active", "notice_given"] as any),
                ne(leases.id, leaseId),
              ),
            );
          if (!stillOccupied) {
            await tx
              .update(units)
              .set({ currentTenantId: null, status: "vacant", leaseStart: null, leaseEnd: null })
              .where(eq(units.id, lease.unitId));
          }
        }
      }

      return lease;
    });
  }

  async createTenantWithLease(input: {
    tenant: InsertUser;
    unitId?: string;
    lease?: InsertLease;
    unitLeaseStart?: Date | null;
    unitLeaseEnd?: Date | null;
  }): Promise<{ user: User; unit: Unit | null; lease: Lease | null }> {
    if (input.lease && !input.unitId) {
      throw new Error("A lease requires an associated unit");
    }
    return await db.transaction(async (tx) => {
      const [user] = await tx.insert(users).values({ ...input.tenant, email: normalizeEmail(input.tenant.email) }).returning();

      let assignedUnit: Unit | null = null;
      let createdLease: Lease | null = null;

      if (input.unitId) {
        // Re-check availability inside the transaction to avoid races.
        const [unit] = await tx
          .select()
          .from(units)
          .where(eq(units.id, input.unitId))
          .for("update");
        if (!unit) throw new Error("Unit not found");
        if (unit.status !== "vacant" || unit.currentTenantId) {
          throw new Error("Unit is no longer available");
        }

        // Guard against a conflicting non-terminal lease on the same unit.
        const blocking = await tx
          .select()
          .from(leases)
          .where(
            and(
              eq(leases.unitId, input.unitId),
              inArray(leases.status, ["active", "notice_given"] as any),
            ),
          );
        if (blocking.length > 0) {
          throw new Error("Unit already has an active or notice-period lease");
        }

        [assignedUnit] = await tx
          .update(units)
          .set({
            currentTenantId: user.id,
            status: "occupied",
            leaseStart: input.unitLeaseStart ?? null,
            leaseEnd: input.unitLeaseEnd ?? null,
          })
          .where(eq(units.id, input.unitId))
          .returning();

        if (input.lease) {
          [createdLease] = await tx
            .insert(leases)
            .values({ ...input.lease, tenantId: user.id })
            .returning();
        }
      }

      return { user, unit: assignedUnit, lease: createdLease };
    });
  }

  // ------------------------------------------------------------
  // Expense methods
  // ------------------------------------------------------------

  async getExpenses(): Promise<Expense[]> {
    return await db.select().from(expenses).orderBy(desc(expenses.expenseDate));
  }

  async getExpensesByProperty(propertyId: string): Promise<Expense[]> {
    return await db
      .select()
      .from(expenses)
      .where(eq(expenses.propertyId, propertyId))
      .orderBy(desc(expenses.expenseDate));
  }

  async getExpensesByOwner(ownerId: string): Promise<Expense[]> {
    return await db
      .select({
        id: expenses.id,
        propertyId: expenses.propertyId,
        unitId: expenses.unitId,
        category: expenses.category,
        description: expenses.description,
        amount: expenses.amount,
        currency: expenses.currency,
        expenseDate: expenses.expenseDate,
        period: expenses.period,
        vendor: expenses.vendor,
        invoiceRef: expenses.invoiceRef,
        receiptUrl: expenses.receiptUrl,
        paidBy: expenses.paidBy,
        approvedBy: expenses.approvedBy,
        maintenanceRequestId: expenses.maintenanceRequestId,
        isDemo: expenses.isDemo,
        createdAt: expenses.createdAt,
        createdBy: expenses.createdBy,
      })
      .from(expenses)
      .innerJoin(properties, eq(expenses.propertyId, properties.id))
      .where(eq(properties.ownerId, ownerId))
      .orderBy(desc(expenses.expenseDate));
  }

  async getExpensesByManager(managerId: string): Promise<Expense[]> {
    return await db
      .select({
        id: expenses.id,
        propertyId: expenses.propertyId,
        unitId: expenses.unitId,
        category: expenses.category,
        description: expenses.description,
        amount: expenses.amount,
        currency: expenses.currency,
        expenseDate: expenses.expenseDate,
        period: expenses.period,
        vendor: expenses.vendor,
        invoiceRef: expenses.invoiceRef,
        receiptUrl: expenses.receiptUrl,
        paidBy: expenses.paidBy,
        approvedBy: expenses.approvedBy,
        maintenanceRequestId: expenses.maintenanceRequestId,
        isDemo: expenses.isDemo,
        createdAt: expenses.createdAt,
        createdBy: expenses.createdBy,
      })
      .from(expenses)
      .innerJoin(properties, eq(expenses.propertyId, properties.id))
      .where(eq(properties.managerId, managerId))
      .orderBy(desc(expenses.expenseDate));
  }

  async getExpense(id: string): Promise<Expense | undefined> {
    const [expense] = await db.select().from(expenses).where(eq(expenses.id, id));
    return expense || undefined;
  }

  async createExpense(expense: InsertExpense): Promise<Expense> {
    const [newExpense] = await db.insert(expenses).values(expense).returning();
    return newExpense;
  }

  async updateExpense(id: string, updates: Partial<Expense>): Promise<Expense> {
    const [expense] = await db
      .update(expenses)
      .set(updates)
      .where(eq(expenses.id, id))
      .returning();
    return expense;
  }

  // ------------------------------------------------------------
  // Maintenance methods
  // ------------------------------------------------------------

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
      .select()
      .from(maintenanceRequests)
      .innerJoin(properties, eq(maintenanceRequests.propertyId, properties.id))
      .where(eq(properties.managerId, managerId))
      .orderBy(desc(maintenanceRequests.createdAt))
      .then((rows) => rows.map((r) => ({
        id: r.maintenance_requests.id,
        unitId: r.maintenance_requests.unitId,
        propertyId: r.maintenance_requests.propertyId,
        requestedBy: r.maintenance_requests.requestedBy,
        assignedTo: r.maintenance_requests.assignedTo,
        assignedAt: r.maintenance_requests.assignedAt,
        title: r.maintenance_requests.title,
        description: r.maintenance_requests.description,
        category: r.maintenance_requests.category,
        priority: r.maintenance_requests.priority,
        status: r.maintenance_requests.status,
        photos: r.maintenance_requests.photos,
        location: r.maintenance_requests.location,
        createdAt: r.maintenance_requests.createdAt,
        closedAt: r.maintenance_requests.closedAt,
        scheduledDate: r.maintenance_requests.scheduledDate,
        scheduledEndDate: r.maintenance_requests.scheduledEndDate,
        startedAt: r.maintenance_requests.startedAt,
        estimatedCost: r.maintenance_requests.estimatedCost,
        actualCost: r.maintenance_requests.actualCost,
        completedAt: r.maintenance_requests.completedAt,
        completionNotes: r.maintenance_requests.completionNotes,
        updatedAt: r.maintenance_requests.updatedAt,
        updatedBy: r.maintenance_requests.updatedBy,
      })));
  }

  async getMaintenanceRequestsByOwner(ownerId: string): Promise<MaintenanceRequest[]> {
    return await db
      .select()
      .from(maintenanceRequests)
      .innerJoin(properties, eq(maintenanceRequests.propertyId, properties.id))
      .where(eq(properties.ownerId, ownerId))
      .orderBy(desc(maintenanceRequests.createdAt))
      .then((rows) => rows.map((r) => ({
        id: r.maintenance_requests.id,
        unitId: r.maintenance_requests.unitId,
        propertyId: r.maintenance_requests.propertyId,
        requestedBy: r.maintenance_requests.requestedBy,
        assignedTo: r.maintenance_requests.assignedTo,
        assignedAt: r.maintenance_requests.assignedAt,
        title: r.maintenance_requests.title,
        description: r.maintenance_requests.description,
        category: r.maintenance_requests.category,
        priority: r.maintenance_requests.priority,
        status: r.maintenance_requests.status,
        photos: r.maintenance_requests.photos,
        location: r.maintenance_requests.location,
        createdAt: r.maintenance_requests.createdAt,
        closedAt: r.maintenance_requests.closedAt,
        scheduledDate: r.maintenance_requests.scheduledDate,
        scheduledEndDate: r.maintenance_requests.scheduledEndDate,
        startedAt: r.maintenance_requests.startedAt,
        estimatedCost: r.maintenance_requests.estimatedCost,
        actualCost: r.maintenance_requests.actualCost,
        completedAt: r.maintenance_requests.completedAt,
        completionNotes: r.maintenance_requests.completionNotes,
        updatedAt: r.maintenance_requests.updatedAt,
        updatedBy: r.maintenance_requests.updatedBy,
      })));
  }

  async getMaintenanceRequest(id: string): Promise<MaintenanceRequest | undefined> {
    const [request] = await db
      .select()
      .from(maintenanceRequests)
      .where(eq(maintenanceRequests.id, id));
    return request || undefined;
  }

  async createMaintenanceRequest(request: InsertMaintenanceRequest): Promise<MaintenanceRequest> {
    const [newRequest] = await db.insert(maintenanceRequests).values(request).returning();
    return newRequest;
  }

  async updateMaintenanceRequest(id: string, updates: Partial<MaintenanceRequest>): Promise<MaintenanceRequest> {
    const [request] = await db
      .update(maintenanceRequests)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(maintenanceRequests.id, id))
      .returning();
    return request;
  }

  // ------------------------------------------------------------
  // Property ↔ maintenance-staff associations
  // ------------------------------------------------------------

  /** Roster of maintenance-staff users associated with a property. */
  async getMaintenanceStaffByProperty(propertyId: string): Promise<User[]> {
    const rows = await db
      .select()
      .from(propertyStaffAssignments)
      .innerJoin(users, eq(propertyStaffAssignments.staffId, users.id))
      .where(
        and(
          eq(propertyStaffAssignments.propertyId, propertyId),
          eq(users.role, "maintenance_staff"),
        ),
      )
      .orderBy(desc(propertyStaffAssignments.createdAt));
    return rows.map((r) => r.users);
  }

  /** Membership check: is this staff member associated with the property? */
  async isStaffAssignedToProperty(propertyId: string, staffId: string): Promise<boolean> {
    const [row] = await db
      .select({ id: propertyStaffAssignments.id })
      .from(propertyStaffAssignments)
      .where(
        and(
          eq(propertyStaffAssignments.propertyId, propertyId),
          eq(propertyStaffAssignments.staffId, staffId),
        ),
      )
      .limit(1);
    return !!row;
  }

  /** Membership check across a set of properties (e.g. a reviewer's whole portfolio). */
  async isStaffAssignedToAnyProperty(propertyIds: string[], staffId: string): Promise<boolean> {
    if (propertyIds.length === 0) return false;
    const [row] = await db
      .select({ id: propertyStaffAssignments.id })
      .from(propertyStaffAssignments)
      .where(
        and(
          inArray(propertyStaffAssignments.propertyId, propertyIds),
          eq(propertyStaffAssignments.staffId, staffId),
        ),
      )
      .limit(1);
    return !!row;
  }

  /** Maintenance staff with a pending KYC submission, across a reviewer's accessible properties. */
  async getPendingKycStaffForProperties(propertyIds: string[]): Promise<User[]> {
    if (propertyIds.length === 0) return [];
    const rows = await db
      .selectDistinctOn([users.id])
      .from(propertyStaffAssignments)
      .innerJoin(users, eq(propertyStaffAssignments.staffId, users.id))
      .where(
        and(
          inArray(propertyStaffAssignments.propertyId, propertyIds),
          eq(users.kycStatus, "pending"),
        ),
      );
    return rows.map((r) => r.users);
  }

  /**
   * Idempotent association creation. If the (property, staff) pair already
   * exists it is returned unchanged rather than erroring.
   */
  async createPropertyStaffAssignment(
    propertyId: string,
    staffId: string,
    assignedBy: string | null,
  ): Promise<PropertyStaffAssignment> {
    const [existing] = await db
      .select()
      .from(propertyStaffAssignments)
      .where(
        and(
          eq(propertyStaffAssignments.propertyId, propertyId),
          eq(propertyStaffAssignments.staffId, staffId),
        ),
      )
      .limit(1);
    if (existing) return existing;

    const [row] = await db
      .insert(propertyStaffAssignments)
      .values({ propertyId, staffId, assignedBy: assignedBy ?? null })
      .onConflictDoNothing({
        target: [propertyStaffAssignments.propertyId, propertyStaffAssignments.staffId],
      })
      .returning();
    if (row) return row;

    // A concurrent insert won the race; return the now-existing row.
    const [after] = await db
      .select()
      .from(propertyStaffAssignments)
      .where(
        and(
          eq(propertyStaffAssignments.propertyId, propertyId),
          eq(propertyStaffAssignments.staffId, staffId),
        ),
      )
      .limit(1);
    return after;
  }

  // ------------------------------------------------------------
  // Payment methods
  // ------------------------------------------------------------

  async getPayments(): Promise<Payment[]> {
    return await db.select().from(payments).orderBy(desc(payments.paymentDate));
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

  async getPaymentsByOwner(ownerId: string): Promise<Payment[]> {
    return await db
      .select()
      .from(payments)
      .innerJoin(units, eq(payments.unitId, units.id))
      .innerJoin(properties, eq(units.propertyId, properties.id))
      .where(eq(properties.ownerId, ownerId))
      .orderBy(desc(payments.paymentDate))
      .then((rows) => rows.map((r) => r.payments));
  }

  async getPaymentsByManager(managerId: string): Promise<Payment[]> {
    return await db
      .select()
      .from(payments)
      .innerJoin(units, eq(payments.unitId, units.id))
      .innerJoin(properties, eq(units.propertyId, properties.id))
      .where(eq(properties.managerId, managerId))
      .orderBy(desc(payments.paymentDate))
      .then((rows) => rows.map((r) => r.payments));
  }

  async getPayment(id: string): Promise<Payment | undefined> {
    const [payment] = await db.select().from(payments).where(eq(payments.id, id));
    return payment || undefined;
  }

  async createPayment(payment: InsertPayment): Promise<Payment> {
    const [newPayment] = await db.insert(payments).values(payment).returning();
    return newPayment;
  }

  async updatePayment(id: string, updates: Partial<Payment>): Promise<Payment> {
    const [payment] = await db
      .update(payments)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(payments.id, id))
      .returning();
    return payment;
  }

  async updatePendingPayment(id: string, updates: Partial<Payment>): Promise<Payment | undefined> {
    const [payment] = await db
      .update(payments)
      .set({ ...updates, updatedAt: new Date() })
      .where(and(eq(payments.id, id), eq(payments.status, "pending")))
      .returning();
    return payment || undefined;
  }

  async findDuplicatePayment(tenantId: string, unitId: string, period: string): Promise<Payment | undefined> {
    const [existing] = await db
      .select()
      .from(payments)
      .where(
        and(
          eq(payments.tenantId, tenantId),
          eq(payments.unitId, unitId),
          eq(payments.period, period),
          ne(payments.status, "failed"),
        ),
      )
      .limit(1);
    return existing || undefined;
  }

  // ------------------------------------------------------------
  // Message methods
  // ------------------------------------------------------------

  async getMessages(): Promise<Message[]> {
    return await db.select().from(messages).orderBy(desc(messages.createdAt));
  }

  async getMessagesByUser(userId: string): Promise<Message[]> {
    return await db
      .select()
      .from(messages)
      .where(
        sql`${messages.senderId} = ${userId} OR ${messages.receiverId} = ${userId}`,
      )
      .orderBy(desc(messages.createdAt));
  }

  async getMessage(id: string): Promise<Message | undefined> {
    const [message] = await db.select().from(messages).where(eq(messages.id, id));
    return message || undefined;
  }

  async createMessage(message: InsertMessage): Promise<Message> {
    const [newMessage] = await db.insert(messages).values(message).returning();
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

  // ------------------------------------------------------------
  // Notification methods
  // ------------------------------------------------------------

  async getNotifications(): Promise<Notification[]> {
    return await db.select().from(notifications).orderBy(desc(notifications.createdAt));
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

  // ------------------------------------------------------------
  // Dashboard stats
  // ------------------------------------------------------------

  async getDashboardStats(userId: string, role: string): Promise<any> {
    switch (role) {
      case "property_manager": {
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
      }

      case "tenant": {
        // Get unit for tenant
        const tenantUnits = await db
          .select()
          .from(units)
          .where(eq(units.currentTenantId, userId))
          .limit(1);

        if (tenantUnits.length === 0) return null;
        const tenantUnit = tenantUnits[0];

        // Get property for unit
        const [tenantProperty] = await db
          .select()
          .from(properties)
          .where(eq(properties.id, tenantUnit.propertyId))
          .limit(1);

        // Get active lease (notice_given still counts as occupying)
        const [activeLease] = await db
          .select()
          .from(leases)
          .where(and(eq(leases.tenantId, userId), inArray(leases.status, ["active", "notice_given"] as any)))
          .orderBy(desc(leases.createdAt))
          .limit(1);

        // Get last payment
        const [lastPayment] = await db
          .select()
          .from(payments)
          .where(eq(payments.tenantId, userId))
          .orderBy(desc(payments.paymentDate))
          .limit(1);

        return {
          unit: tenantUnit,
          property: tenantProperty ?? null,
          activeLease: activeLease ?? null,
          lastPayment: lastPayment ?? null,
        };
      }

      case "landlord": {
        const [ownedProperties] = await db
          .select({ count: count(properties.id) })
          .from(properties)
          .where(eq(properties.ownerId, userId));

        const [totalUnitsRow] = await db
          .select({ count: count(units.id) })
          .from(units)
          .innerJoin(properties, eq(units.propertyId, properties.id))
          .where(eq(properties.ownerId, userId));

        const [occupiedUnitsRow] = await db
          .select({ count: count(units.id) })
          .from(units)
          .innerJoin(properties, eq(units.propertyId, properties.id))
          .where(and(eq(properties.ownerId, userId), eq(units.status, "occupied")));

        return {
          totalProperties: ownedProperties.count,
          totalUnits: totalUnitsRow.count,
          occupiedUnits: occupiedUnitsRow.count,
          occupancyRate:
            Number(totalUnitsRow.count) > 0
              ? Math.round((Number(occupiedUnitsRow.count) / Number(totalUnitsRow.count)) * 100)
              : 0,
        };
      }

      case "maintenance_staff": {
        const [assignedToday] = await db
          .select({ count: count(maintenanceRequests.id) })
          .from(maintenanceRequests)
          .where(
            and(
              eq(maintenanceRequests.assignedTo, userId),
              sql`DATE(${maintenanceRequests.assignedAt}) = CURRENT_DATE`,
            ),
          );

        const [inProgress] = await db
          .select({ count: count(maintenanceRequests.id) })
          .from(maintenanceRequests)
          .where(
            and(
              eq(maintenanceRequests.assignedTo, userId),
              eq(maintenanceRequests.status, "in_progress"),
            ),
          );

        const [urgent] = await db
          .select({ count: count(maintenanceRequests.id) })
          .from(maintenanceRequests)
          .where(
            and(
              eq(maintenanceRequests.assignedTo, userId),
              eq(maintenanceRequests.priority, "high"),
              eq(maintenanceRequests.status, "open"),
            ),
          );

        return {
          assignedToday: assignedToday.count,
          inProgress: inProgress.count,
          urgent: urgent.count,
        };
      }

      default:
        return {};
    }
  }

  // ------------------------------------------------------------
  // Financial summary — exact frontend contract, all persisted data
  // ------------------------------------------------------------

  async getFinancialSummary(userId: string, role: string, periodParam?: string): Promise<FinancialSummary> {
    // ------------------------------------------------------------------
    // Africa/Lagos is a fixed UTC+1 offset (no DST). A calendar month in
    // Lagos local time therefore begins at 23:00 UTC on the last day of
    // the previous month. We work with half-open windows [start, nextStart).
    // ------------------------------------------------------------------
    const LAGOS_OFFSET_MS = 1 * 60 * 60 * 1000; // UTC+1

    /** Instant (UTC) of the first millisecond of a Lagos calendar month. */
    const lagosMonthStart = (year: number, monthIndex0: number): Date =>
      new Date(Date.UTC(year, monthIndex0, 1, 0, 0, 0, 0) - LAGOS_OFFSET_MS);

    /** {year, month0} of a canonical YYYY-MM (or the current Lagos month). */
    const resolveYearMonth = (param?: string): { year: number; month0: number } => {
      if (param && /^\d{4}-(0[1-9]|1[0-2])$/.test(param)) {
        const [y, m] = param.split("-").map(Number);
        return { year: y, month0: m - 1 };
      }
      // Current Lagos month derived from "now" shifted into Lagos local time.
      const nowLagos = new Date(Date.now() + LAGOS_OFFSET_MS);
      return { year: nowLagos.getUTCFullYear(), month0: nowLagos.getUTCMonth() };
    };

    const { year: curY, month0: curM } = resolveYearMonth(periodParam);
    const currentStart = lagosMonthStart(curY, curM);
    const currentEnd = lagosMonthStart(curY, curM + 1); // exclusive (next month start)
    const prevStart = lagosMonthStart(curY, curM - 1);
    const prevEnd = currentStart; // exclusive

    // Canonical period keys (YYYY-MM) for each window.
    const pad2 = (n: number) => String(n).padStart(2, "0");
    const canonicalOf = (start: Date): string => {
      // The canonical month is the Lagos-local month at `start` + a sliver.
      const lagos = new Date(start.getTime() + LAGOS_OFFSET_MS);
      return `${lagos.getUTCFullYear()}-${pad2(lagos.getUTCMonth() + 1)}`;
    };
    const currentCanonical = canonicalOf(currentStart);
    const prevCanonical = canonicalOf(prevStart);

    // Legacy human label ("January 2024") accepted for reads only.
    const legacyLabelOf = (start: Date): string => {
      const lagos = new Date(start.getTime() + LAGOS_OFFSET_MS);
      return new Date(Date.UTC(lagos.getUTCFullYear(), lagos.getUTCMonth(), 1))
        .toLocaleString("en", { month: "long", year: "numeric", timeZone: "UTC" });
    };
    const currentLegacy = legacyLabelOf(currentStart);
    const prevLegacy = legacyLabelOf(prevStart);

    const isoDate = (d: Date) => d.toISOString().slice(0, 10);
    const humanLabel = (start: Date) => legacyLabelOf(start);

    // Human display labels use inclusive end-date semantics (last day in-period).
    const periodLabel: FinancialPeriodLabel = {
      start: isoDate(new Date(currentStart.getTime() + LAGOS_OFFSET_MS)),
      end: isoDate(new Date(currentEnd.getTime() + LAGOS_OFFSET_MS - 24 * 60 * 60 * 1000)),
      label: humanLabel(currentStart),
    };
    const prevPeriodLabel: FinancialPeriodLabel = {
      start: isoDate(new Date(prevStart.getTime() + LAGOS_OFFSET_MS)),
      end: isoDate(new Date(prevEnd.getTime() + LAGOS_OFFSET_MS - 24 * 60 * 60 * 1000)),
      label: humanLabel(prevStart),
    };

    // Resolve properties in scope
    let scopedProperties: Property[];
    if (role === "landlord") {
      scopedProperties = await this.getPropertiesByOwner(userId);
    } else if (role === "property_manager") {
      scopedProperties = await this.getPropertiesByManager(userId);
    } else {
      scopedProperties = await this.getProperties();
    }

    const propertyIds = scopedProperties.map((p) => p.id);

    const emptyTotals = (): FinancialTotals => ({
      collectedRent: 0, expectedRent: 0, outstandingBalance: 0,
      operatingExpenses: 0, maintenanceCosts: 0, netOperatingIncome: 0,
    });

    if (propertyIds.length === 0) {
      return {
        source: "persisted",
        period: periodLabel,
        previousPeriod: prevPeriodLabel,
        totals: emptyTotals(),
        previousTotals: emptyTotals(),
        occupancy: { totalUnits: 0, occupiedUnits: 0, rate: 0 },
        properties: [],
        recentActivity: [],
        isDemo: false,
      };
    }

    // All units across scoped properties
    const allUnits = await db
      .select({ id: units.id, propertyId: units.propertyId, status: units.status, rentAmount: units.rentAmount })
      .from(units)
      .where(inArray(units.propertyId, propertyIds));
    const allUnitIds = allUnits.map((u) => u.id);

    // All non-draft leases across scoped properties (for expected rent + period occupancy).
    const scopedLeases = allUnitIds.length
      ? await db
          .select({
            id: leases.id,
            unitId: leases.unitId,
            propertyId: leases.propertyId,
            startDate: leases.startDate,
            endDate: leases.endDate,
            terminatedAt: leases.terminatedAt,
            rentAmount: leases.rentAmount,
            status: leases.status,
          })
          .from(leases)
          .where(and(inArray(leases.propertyId, propertyIds), sql`${leases.status} <> 'draft'`))
      : [];

    // All completed, non-demo payments for scoped units (period matched in JS).
    const completedPayments = allUnitIds.length
      ? await db
          .select({
            unitId: payments.unitId,
            amount: payments.amount,
            paidAmount: payments.paidAmount,
            period: payments.period,
            isDemo: payments.isDemo,
          })
          .from(payments)
          .where(and(inArray(payments.unitId, allUnitIds), eq(payments.status, "completed")))
      : [];

    // All non-demo expenses for scoped properties (window matched in JS).
    const scopedExpenses = await db
      .select({
        propertyId: expenses.propertyId,
        category: expenses.category,
        amount: expenses.amount,
        expenseDate: expenses.expenseDate,
        maintenanceRequestId: expenses.maintenanceRequestId,
        isDemo: expenses.isDemo,
      })
      .from(expenses)
      .where(inArray(expenses.propertyId, propertyIds));

    // Completed maintenance work orders (for actualCost fallback).
    const scopedMaintenance = await db
      .select({
        id: maintenanceRequests.id,
        propertyId: maintenanceRequests.propertyId,
        status: maintenanceRequests.status,
        actualCost: maintenanceRequests.actualCost,
        completedAt: maintenanceRequests.completedAt,
        createdAt: maintenanceRequests.createdAt,
      })
      .from(maintenanceRequests)
      .where(inArray(maintenanceRequests.propertyId, propertyIds));

    // ------------------------------------------------------------------
    // Overlap + proration helpers (inclusive end-date semantics).
    // A lease with an endDate covers through the end of that calendar day,
    // so we treat its effective exclusive end as endDate + 1 day.
    // ------------------------------------------------------------------
    const DAY_MS = 24 * 60 * 60 * 1000;
    // Round accumulated currency totals to whole cents to avoid floating-point drift.
    const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;
    /**
     * Effective exclusive end instant of a lease.
     * - An endDate covers through the end of that calendar day (inclusive), so
     *   its exclusive end is endDate + 1 day.
     * - A terminatedAt is an exact instant (the lease stops accruing then).
     * We cap at the MINIMUM of the two so a terminated open-ended lease does
     * not accrue forever, and a lease terminated early stops on time.
     */
    const leaseEffectiveExclusiveEnd = (
      endDate: Date | null,
      terminatedAt: Date | null,
    ): number => {
      const byEnd = endDate ? endDate.getTime() + DAY_MS : Number.POSITIVE_INFINITY;
      const byTerm = terminatedAt ? terminatedAt.getTime() : Number.POSITIVE_INFINITY;
      return Math.min(byEnd, byTerm);
    };

    /**
     * Fraction (0..1) of the [periodStart, periodEnd) window that the lease
     * covers, using inclusive lease end-date semantics capped by any exact
     * terminatedAt instant. Partial periods are prorated by covered time.
     */
    const overlapFraction = (
      leaseStart: Date,
      leaseEnd: Date | null,
      terminatedAt: Date | null,
      periodStart: Date,
      periodEnd: Date,
    ): number => {
      const ls = leaseStart.getTime();
      const le = leaseEffectiveExclusiveEnd(leaseEnd, terminatedAt);
      const ps = periodStart.getTime();
      const pe = periodEnd.getTime();
      const overlapStart = Math.max(ls, ps);
      const overlapEnd = Math.min(le, pe);
      if (overlapEnd <= overlapStart) return 0;
      return (overlapEnd - overlapStart) / (pe - ps);
    };

    // Compute totals for a set of units/properties over one half-open window.
    const computeTotals = (
      uIds: string[],
      pIds: string[],
      periodStart: Date,
      periodEnd: Date,
      canonical: string,
      legacyLabel: string,
    ): FinancialTotals & { totalUnits: number; occupiedUnits: number } => {
      const uSet = new Set(uIds);
      const pSet = new Set(pIds);

      // Expected rent + period occupancy from non-draft leases overlapping the
      // window. Accumulate per-unit so outstanding can be computed per unit.
      let expectedRent = 0;
      const occupiedUnitSet = new Set<string>();
      const expectedByUnit = new Map<string, number>();
      for (const lease of scopedLeases) {
        if (!uSet.has(lease.unitId)) continue;
        const frac = overlapFraction(
          lease.startDate,
          lease.endDate ?? null,
          lease.terminatedAt ?? null,
          periodStart,
          periodEnd,
        );
        if (frac <= 0) continue;
        const amt = Number(lease.rentAmount) * frac;
        expectedRent += amt;
        expectedByUnit.set(lease.unitId, (expectedByUnit.get(lease.unitId) ?? 0) + amt);
        occupiedUnitSet.add(lease.unitId);
      }

      // Collected rent: completed, non-demo payments matching the canonical
      // period (legacy "Month YYYY" label recognized as a fallback).
      // Accumulate per-unit as well as in aggregate.
      let collectedRent = 0;
      const collectedByUnit = new Map<string, number>();
      for (const p of completedPayments) {
        if (p.isDemo) continue;
        if (!uSet.has(p.unitId)) continue;
        if (p.period === canonical || p.period === legacyLabel) {
          const amt = Number(p.paidAmount ?? p.amount);
          collectedRent += amt;
          collectedByUnit.set(p.unitId, (collectedByUnit.get(p.unitId) ?? 0) + amt);
        }
      }

      // Outstanding is summed PER UNIT so an overpayment on one unit cannot
      // mask another unit's arrears. Consider every unit that either expected
      // or collected rent this period.
      const unitsForOutstanding = new Set<string>([
        ...Array.from(expectedByUnit.keys()),
        ...Array.from(collectedByUnit.keys()),
      ]);
      let outstandingBalance = 0;
      for (const uid of Array.from(unitsForOutstanding)) {
        const exp = expectedByUnit.get(uid) ?? 0;
        const col = collectedByUnit.get(uid) ?? 0;
        outstandingBalance += Math.max(0, exp - col);
      }

      // Operating + maintenance expenses in the half-open window, non-demo.
      let operatingExpenses = 0;
      let maintenanceCosts = 0;
      const expensedMaintenanceIds = new Set<string>();
      for (const e of scopedExpenses) {
        if (e.isDemo) continue;
        if (!pSet.has(e.propertyId)) continue;
        const t = e.expenseDate.getTime();
        if (t < periodStart.getTime() || t >= periodEnd.getTime()) continue;
        if (e.category === "maintenance") {
          maintenanceCosts += Number(e.amount);
          if (e.maintenanceRequestId) expensedMaintenanceIds.add(e.maintenanceRequestId);
        } else {
          operatingExpenses += Number(e.amount);
        }
      }
      // Track any maintenance expense (even outside window) so we never
      // double-count an actualCost fallback for a work order that has a
      // linked expense recorded elsewhere.
      const anyLinkedExpenseIds = new Set<string>();
      for (const e of scopedExpenses) {
        if (e.isDemo) continue;
        if (e.category === "maintenance" && e.maintenanceRequestId) {
          anyLinkedExpenseIds.add(e.maintenanceRequestId);
        }
      }

      // Include actualCost for completed AND closed work orders that have no
      // linked maintenance expense at all; recognized in the period they
      // completed. Including "closed" ensures the cost does not disappear when
      // a manager closes a completed work order.
      for (const m of scopedMaintenance) {
        if (!pSet.has(m.propertyId)) continue;
        if (m.status !== "completed" && m.status !== "closed") continue;
        if (m.actualCost == null) continue;
        if (anyLinkedExpenseIds.has(m.id)) continue;
        const at = (m.completedAt ?? m.createdAt).getTime();
        if (at < periodStart.getTime() || at >= periodEnd.getTime()) continue;
        maintenanceCosts += Number(m.actualCost);
      }

      const theseUnits = allUnits.filter((u) => uSet.has(u.id));
      return {
        collectedRent: round2(collectedRent),
        expectedRent: round2(expectedRent),
        outstandingBalance: round2(outstandingBalance),
        operatingExpenses: round2(operatingExpenses),
        maintenanceCosts: round2(maintenanceCosts),
        netOperatingIncome: round2(collectedRent - operatingExpenses - maintenanceCosts),
        totalUnits: theseUnits.length,
        occupiedUnits: occupiedUnitSet.size,
      };
    };

    const currentTotalsRaw = computeTotals(allUnitIds, propertyIds, currentStart, currentEnd, currentCanonical, currentLegacy);
    const prevTotalsRaw = computeTotals(allUnitIds, propertyIds, prevStart, prevEnd, prevCanonical, prevLegacy);

    const { totalUnits: totTotalUnits, occupiedUnits: totOccupied, ...currentTotals } = currentTotalsRaw;
    const { totalUnits: _pt, occupiedUnits: _po, ...previousTotals } = prevTotalsRaw;

    const occupancy: FinancialOccupancy = {
      totalUnits: totTotalUnits,
      occupiedUnits: totOccupied,
      rate: totTotalUnits > 0 ? Math.round((totOccupied / totTotalUnits) * 100) : 0,
    };

    // Per-property rows (current period).
    const propertyRows: PropertyFinancialRow[] = scopedProperties.map((prop) => {
      const propUnitIds = allUnits.filter((u) => u.propertyId === prop.id).map((u) => u.id);
      const raw = computeTotals(propUnitIds, [prop.id], currentStart, currentEnd, currentCanonical, currentLegacy);
      return {
        propertyId: prop.id,
        propertyName: prop.name,
        propertyType: prop.propertyType,
        totalUnits: raw.totalUnits,
        occupiedUnits: raw.occupiedUnits,
        collectedRent: raw.collectedRent,
        expectedRent: raw.expectedRent,
        outstandingBalance: raw.outstandingBalance,
        operatingExpenses: raw.operatingExpenses,
        maintenanceCosts: raw.maintenanceCosts,
        netOperatingIncome: raw.netOperatingIncome,
      };
    });

    // Recent activity (payments + expenses + maintenance), limit 20.
    // Demo rows are surfaced (clearly flagged) but never mixed into live totals.
    const recentActivity: FinancialActivityItem[] = [];

    if (allUnitIds.length > 0) {
      const recentPayments = await db
        .select()
        .from(payments)
        .where(inArray(payments.unitId, allUnitIds))
        .orderBy(desc(payments.paymentDate))
        .limit(10);

      for (const p of recentPayments) {
        recentActivity.push({
          id: p.id,
          type: "payment",
          title: p.isDemo ? "Rent payment (demo)" : "Rent payment",
          description: `${p.period} — ${p.status}`,
          amount: Number(p.paidAmount ?? p.amount),
          date: p.paymentDate.toISOString(),
          isDemo: p.isDemo,
        });
      }
    }

    const recentExpenses = await db
      .select()
      .from(expenses)
      .where(inArray(expenses.propertyId, propertyIds))
      .orderBy(desc(expenses.expenseDate))
      .limit(10);

    for (const e of recentExpenses) {
      recentActivity.push({
        id: e.id,
        type: "expense",
        title: `${e.category.replace(/_/g, " ")} expense${e.isDemo ? " (demo)" : ""}`,
        description: e.description,
        amount: Number(e.amount),
        date: e.expenseDate.toISOString(),
        isDemo: e.isDemo,
      });
    }

    const recentMaintenance = await db
      .select()
      .from(maintenanceRequests)
      .where(inArray(maintenanceRequests.propertyId, propertyIds))
      .orderBy(desc(maintenanceRequests.createdAt))
      .limit(10);

    for (const m of recentMaintenance) {
      recentActivity.push({
        id: m.id,
        type: "maintenance",
        title: m.title,
        description: `${m.priority} priority — ${m.status}`,
        amount: m.actualCost ? Number(m.actualCost) : undefined,
        date: m.createdAt.toISOString(),
        isDemo: false,
      });
    }

    recentActivity.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    const top20 = recentActivity.slice(0, 20);
    const hasDemo = top20.some((i) => i.isDemo);

    return {
      source: "persisted",
      period: periodLabel,
      previousPeriod: prevPeriodLabel,
      totals: currentTotals,
      previousTotals,
      occupancy,
      properties: propertyRows,
      recentActivity: top20,
      isDemo: hasDemo,
    };
  }
}

export const storage = new DatabaseStorage();
