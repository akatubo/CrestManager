import { sql, relations } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, decimal, integer, boolean, json, jsonb, uniqueIndex, index, customType } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// Users table
export const users = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  phone: text("phone"),
  role: text("role", { enum: ["property_manager", "tenant", "maintenance_staff", "landlord"] }).notNull(),
  password: text("password").notNull(),
  profilePhotoUrl: text("profile_photo_url"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  lastLogin: timestamp("last_login"),
  emailNotifications: boolean("email_notifications").default(true).notNull(),
  smsNotifications: boolean("sms_notifications").default(false).notNull(),
  maintenanceAlerts: boolean("maintenance_alerts").default(true).notNull(),
  paymentReminders: boolean("payment_reminders").default(true).notNull(),
  kycStatus: text("kyc_status", {
    enum: ["not_submitted", "pending", "approved", "rejected"],
  }).default("not_submitted").notNull(),
  kycDocumentUrl: text("kyc_document_url"),
  kycSubmittedAt: timestamp("kyc_submitted_at"),
  kycReviewedAt: timestamp("kyc_reviewed_at"),
  kycReviewedBy: varchar("kyc_reviewed_by"), // self-reference to users.id, omitted like leases.renewalOfLeaseId
  kycRejectionReason: text("kyc_rejection_reason"),
  // Who invited this account (tenant or maintenance staff), so KYC review
  // scoping still works before any property/unit/roster association exists.
  invitedBy: varchar("invited_by"),
}, (table) => ({
  // Emails are case-insensitive: "A@x.com" and "a@x.com" are one account.
  emailLowerUnique: uniqueIndex("users_email_lower_uniq").on(sql`lower(${table.email})`),
}));

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "bytea",
});

/**
 * Identity documents. Kept in the database, never in public file storage, and
 * only readable through GET /api/kyc/:userId/document. One current document
 * per user; resubmitting replaces it.
 */
export const kycDocuments = pgTable("kyc_documents", {
  userId: varchar("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  contentType: text("content_type").notNull(),
  data: bytea("data").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

/** Single-use password reset tokens. Only the SHA-256 of a token is stored. */
export const passwordResetTokens = pgTable("password_reset_tokens", {
  tokenHash: varchar("token_hash").primaryKey(),
  userId: varchar("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  userIdx: index("password_reset_tokens_user_idx").on(table.userId),
}));

/** Shared attempt counters, so limits hold across serverless instances. */
export const authThrottle = pgTable("auth_throttle", {
  key: varchar("key").primaryKey(),
  count: integer("count").notNull(),
  resetAt: timestamp("reset_at", { withTimezone: true }).notNull(),
});

/** connect-pg-simple's session table, declared so db:push never drops it. */
export const sessions = pgTable("session", {
  sid: varchar("sid").primaryKey(),
  sess: json("sess").notNull(),
  expire: timestamp("expire", { precision: 6 }).notNull(),
}, (table) => ({
  expireIdx: index("IDX_session_expire").on(table.expire),
}));

// Properties table
export const properties = pgTable("properties", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  propertyType: text("property_type", {
    enum: ["tenancy_house", "shortlet_apartment", "hotel"],
  }).default("tenancy_house").notNull(),
  address: text("address").notNull(),
  region: text("region").notNull(),
  location: jsonb("location").$type<{ lat: number; lng: number }>(),
  photoUrls: jsonb("photo_urls").$type<string[]>(),
  ownerId: varchar("owner_id").references(() => users.id).notNull(),
  managerId: varchar("manager_id").references(() => users.id),
  status: text("status", { enum: ["active", "inactive", "under_maintenance"] }).default("active").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  description: text("description"),
  updatedAt: timestamp("updated_at"),
});

// Units table
export const units = pgTable("units", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  propertyId: varchar("property_id").references(() => properties.id).notNull(),
  unitNumber: text("unit_number").notNull(),
  floor: text("floor"),
  type: text("type", { enum: ["apartment", "room", "house"] }).notNull(),
  status: text("status", { enum: ["occupied", "vacant", "reserved"] }).default("vacant").notNull(),
  currentTenantId: varchar("current_tenant_id").references(() => users.id),
  rentAmount: decimal("rent_amount", { precision: 10, scale: 2 }).notNull(),
  leaseStart: timestamp("lease_start"),
  leaseEnd: timestamp("lease_end"),
});

// Leases table — auditable lease lifecycle
export const leases = pgTable(
  "leases",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    unitId: varchar("unit_id").references(() => units.id).notNull(),
    tenantId: varchar("tenant_id").references(() => users.id).notNull(),
    propertyId: varchar("property_id").references(() => properties.id).notNull(),
    startDate: timestamp("start_date").notNull(),
    endDate: timestamp("end_date"),
    rentAmount: decimal("rent_amount", { precision: 10, scale: 2 }).notNull(),
    depositAmount: decimal("deposit_amount", { precision: 10, scale: 2 }),
    status: text("status", {
      enum: ["draft", "active", "notice_given", "expired", "terminated"],
    }).default("draft").notNull(),
    signedAt: timestamp("signed_at"),
    noticeGivenAt: timestamp("notice_given_at"),
    terminatedAt: timestamp("terminated_at"),
    terminationReason: text("termination_reason"),
    renewalOfLeaseId: varchar("renewal_of_lease_id"),
    notes: text("notes"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at"),
    createdBy: varchar("created_by").references(() => users.id),
  },
  (table) => ({
    unitActiveNoticeUnique: uniqueIndex("leases_unit_active_notice_uniq")
      .on(table.unitId)
      .where(sql`${table.status} IN ('active', 'notice_given')`),
  }),
);

// Payments table — extended with ledger metadata
export const payments = pgTable(
  "payments",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: varchar("tenant_id").references(() => users.id).notNull(),
    unitId: varchar("unit_id").references(() => units.id).notNull(),
    leaseId: varchar("lease_id").references(() => leases.id),
    amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
    paymentDate: timestamp("payment_date").defaultNow().notNull(),
    paymentMethod: text("payment_method", { enum: ["card", "bank_transfer", "cash", "other"] }).notNull(),
    status: text("status", { enum: ["pending", "completed", "failed"] }).default("pending").notNull(),
    reference: text("reference"),
    period: text("period").notNull(), // canonical YYYY-MM for new records
    dueDate: timestamp("due_date"),
    paidAmount: decimal("paid_amount", { precision: 10, scale: 2 }),
    balanceBefore: decimal("balance_before", { precision: 10, scale: 2 }),
    balanceAfter: decimal("balance_after", { precision: 10, scale: 2 }),
    notes: text("notes"),
    isDemo: boolean("is_demo").default(false).notNull(),
    recordedBy: varchar("recorded_by").references(() => users.id),
    verifiedAt: timestamp("verified_at"),
    verifiedBy: varchar("verified_by").references(() => users.id),
    updatedAt: timestamp("updated_at"),
  },
  (table) => ({
    tenantUnitPeriodUnique: uniqueIndex("payments_tenant_unit_period_non_failed_uniq")
      .on(table.tenantId, table.unitId, table.period)
      .where(sql`${table.status} <> 'failed'`),
  }),
);

// Maintenance requests table — scheduling/cost/completion + startedAt field
// NOTE: declared before expenses to avoid forward-reference risk at runtime
export const maintenanceRequests = pgTable("maintenance_requests", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  unitId: varchar("unit_id").references(() => units.id).notNull(),
  propertyId: varchar("property_id").references(() => properties.id).notNull(),
  requestedBy: varchar("requested_by").references(() => users.id).notNull(),
  assignedTo: varchar("assigned_to").references(() => users.id),
  assignedAt: timestamp("assigned_at"),
  title: text("title").notNull(),
  description: text("description").notNull(),
  category: text("category").notNull(),
  priority: text("priority", { enum: ["low", "medium", "high"] }).default("medium").notNull(),
  status: text("status", {
    enum: ["open", "in_progress", "scheduled", "completed", "closed"],
  }).default("open").notNull(),
  photos: jsonb("photos"),
  location: text("location"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  closedAt: timestamp("closed_at"),
  // Scheduling
  scheduledDate: timestamp("scheduled_date"),
  scheduledEndDate: timestamp("scheduled_end_date"),
  // Work lifecycle timestamps
  startedAt: timestamp("started_at"),
  completedAt: timestamp("completed_at"),
  // Cost
  estimatedCost: decimal("estimated_cost", { precision: 10, scale: 2 }),
  actualCost: decimal("actual_cost", { precision: 10, scale: 2 }),
  // Completion
  completionNotes: text("completion_notes"),
  // Audit
  updatedAt: timestamp("updated_at"),
  updatedBy: varchar("updated_by").references(() => users.id),
});

// Operating / maintenance expense records
// Declared after maintenanceRequests to avoid forward-reference at runtime
export const expenses = pgTable("expenses", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  propertyId: varchar("property_id").references(() => properties.id).notNull(),
  unitId: varchar("unit_id").references(() => units.id),
  category: text("category", {
    enum: ["operating", "maintenance", "utility", "insurance", "tax", "management_fee", "other"],
  }).notNull(),
  description: text("description").notNull(),
  amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
  currency: text("currency").default("NGN").notNull(),
  expenseDate: timestamp("expense_date").notNull(),
  period: text("period"),
  vendor: text("vendor"),
  invoiceRef: text("invoice_ref"),
  receiptUrl: text("receipt_url"),
  paidBy: varchar("paid_by").references(() => users.id),
  approvedBy: varchar("approved_by").references(() => users.id),
  maintenanceRequestId: varchar("maintenance_request_id").references(() => maintenanceRequests.id),
  isDemo: boolean("is_demo").default(false).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  createdBy: varchar("created_by").references(() => users.id),
});

// Tenancy table (legacy — keep for compatibility)
export const tenancy = pgTable("tenancy", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  unitId: varchar("unit_id").references(() => units.id).notNull(),
  tenantId: varchar("tenant_id").references(() => users.id).notNull(),
  startDate: timestamp("start_date").notNull(),
  endDate: timestamp("end_date"),
  status: text("status", { enum: ["active", "ended", "notice_given"] }).default("active").notNull(),
});

// Messages table
export const messages = pgTable("messages", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  senderId: varchar("sender_id").references(() => users.id).notNull(),
  receiverId: varchar("receiver_id").references(() => users.id).notNull(),
  subject: text("subject"),
  content: text("content").notNull(),
  isRead: boolean("is_read").default(false).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Notifications table
export const notifications = pgTable("notifications", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").references(() => users.id).notNull(),
  type: text("type").notNull(),
  title: text("title").notNull(),
  message: text("message").notNull(),
  isRead: boolean("is_read").default(false).notNull(),
  relatedId: varchar("related_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Property ↔ maintenance-staff association (roster of staff who may be
// assigned work orders on a property). One row per (property, staff) pair.
export const propertyStaffAssignments = pgTable(
  "property_staff_assignments",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    propertyId: varchar("property_id").references(() => properties.id).notNull(),
    staffId: varchar("staff_id").references(() => users.id).notNull(),
    assignedBy: varchar("assigned_by").references(() => users.id),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    propertyStaffUnique: uniqueIndex("property_staff_assignments_property_staff_uniq").on(
      table.propertyId,
      table.staffId,
    ),
  }),
);

// ============================================================
// Relations
// ============================================================

export const usersRelations = relations(users, ({ many }) => ({
  ownedProperties: many(properties, { relationName: "propertyOwner" }),
  managedProperties: many(properties, { relationName: "propertyManager" }),
  tenancies: many(tenancy),
  leases: many(leases),
  maintenanceRequests: many(maintenanceRequests, { relationName: "maintenanceRequester" }),
  assignedMaintenance: many(maintenanceRequests, { relationName: "maintenanceAssignee" }),
  payments: many(payments),
  sentMessages: many(messages, { relationName: "messageSender" }),
  receivedMessages: many(messages, { relationName: "messageReceiver" }),
  notifications: many(notifications),
  expenses: many(expenses),
}));

export const propertiesRelations = relations(properties, ({ one, many }) => ({
  owner: one(users, {
    fields: [properties.ownerId],
    references: [users.id],
    relationName: "propertyOwner",
  }),
  manager: one(users, {
    fields: [properties.managerId],
    references: [users.id],
    relationName: "propertyManager",
  }),
  units: many(units),
  maintenanceRequests: many(maintenanceRequests),
  leases: many(leases),
  expenses: many(expenses),
}));

export const unitsRelations = relations(units, ({ one, many }) => ({
  property: one(properties, {
    fields: [units.propertyId],
    references: [properties.id],
  }),
  currentTenant: one(users, {
    fields: [units.currentTenantId],
    references: [users.id],
  }),
  tenancies: many(tenancy),
  leases: many(leases),
  maintenanceRequests: many(maintenanceRequests),
  payments: many(payments),
  expenses: many(expenses),
}));

export const leasesRelations = relations(leases, ({ one, many }) => ({
  unit: one(units, {
    fields: [leases.unitId],
    references: [units.id],
  }),
  tenant: one(users, {
    fields: [leases.tenantId],
    references: [users.id],
  }),
  property: one(properties, {
    fields: [leases.propertyId],
    references: [properties.id],
  }),
  payments: many(payments),
}));

export const maintenanceRequestsRelations = relations(maintenanceRequests, ({ one, many }) => ({
  unit: one(units, {
    fields: [maintenanceRequests.unitId],
    references: [units.id],
  }),
  property: one(properties, {
    fields: [maintenanceRequests.propertyId],
    references: [properties.id],
  }),
  requester: one(users, {
    fields: [maintenanceRequests.requestedBy],
    references: [users.id],
    relationName: "maintenanceRequester",
  }),
  assignee: one(users, {
    fields: [maintenanceRequests.assignedTo],
    references: [users.id],
    relationName: "maintenanceAssignee",
  }),
  expenses: many(expenses),
}));

export const expensesRelations = relations(expenses, ({ one }) => ({
  property: one(properties, {
    fields: [expenses.propertyId],
    references: [properties.id],
  }),
  unit: one(units, {
    fields: [expenses.unitId],
    references: [units.id],
  }),
  maintenanceRequest: one(maintenanceRequests, {
    fields: [expenses.maintenanceRequestId],
    references: [maintenanceRequests.id],
  }),
  paidByUser: one(users, {
    fields: [expenses.paidBy],
    references: [users.id],
  }),
}));

export const tenancyRelations = relations(tenancy, ({ one }) => ({
  unit: one(units, {
    fields: [tenancy.unitId],
    references: [units.id],
  }),
  tenant: one(users, {
    fields: [tenancy.tenantId],
    references: [users.id],
  }),
}));

export const paymentsRelations = relations(payments, ({ one }) => ({
  tenant: one(users, {
    fields: [payments.tenantId],
    references: [users.id],
  }),
  unit: one(units, {
    fields: [payments.unitId],
    references: [units.id],
  }),
  lease: one(leases, {
    fields: [payments.leaseId],
    references: [leases.id],
  }),
}));

export const messagesRelations = relations(messages, ({ one }) => ({
  sender: one(users, {
    fields: [messages.senderId],
    references: [users.id],
    relationName: "messageSender",
  }),
  receiver: one(users, {
    fields: [messages.receiverId],
    references: [users.id],
    relationName: "messageReceiver",
  }),
}));

export const notificationsRelations = relations(notifications, ({ one }) => ({
  user: one(users, {
    fields: [notifications.userId],
    references: [users.id],
  }),
}));

export const propertyStaffAssignmentsRelations = relations(propertyStaffAssignments, ({ one }) => ({
  property: one(properties, {
    fields: [propertyStaffAssignments.propertyId],
    references: [properties.id],
  }),
  staff: one(users, {
    fields: [propertyStaffAssignments.staffId],
    references: [users.id],
    relationName: "propertyStaffMember",
  }),
  assigner: one(users, {
    fields: [propertyStaffAssignments.assignedBy],
    references: [users.id],
    relationName: "propertyStaffAssigner",
  }),
}));

// ============================================================
// Canonical period + safe ISO date helpers
// ============================================================

/** Canonical financial period: strict YYYY-MM. */
export const CANONICAL_PERIOD_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Legacy human month label, e.g. "January 2024" — optionally recognized for reads. */
export const LEGACY_PERIOD_REGEX =
  /^(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4}$/;

/** Zod validator enforcing a canonical, real calendar month in YYYY-MM form. */
export const canonicalPeriodSchema = z
  .string()
  .regex(CANONICAL_PERIOD_REGEX, "period must be a canonical YYYY-MM value (e.g. 2024-01)");

const positiveMoneySchema = z.string().refine(
  (value) => Number.isFinite(Number(value)) && Number(value) > 0,
  "amount must be greater than zero",
);

const optionalNonNegativeMoneySchema = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.string().refine(
    (value) => Number.isFinite(Number(value)) && Number(value) >= 0,
    "amount cannot be negative",
  ).optional().nullable(),
);

/**
 * Parse an incoming ISO JSON date string (or Date) into a Date, rejecting
 * anything unparseable. Returns undefined for null/undefined inputs so that
 * optional/nullable fields keep working.
 */
const parseIsoDate = (value: unknown) => {
  if (value === null || value === undefined || value === "") return undefined;
  if (value instanceof Date) return isNaN(value.getTime()) ? undefined : value;
  if (typeof value === "string" || typeof value === "number") {
    const parsed = new Date(value);
    return isNaN(parsed.getTime()) ? undefined : parsed;
  }
  return undefined;
};

export const isoDateSchema = z.preprocess(parseIsoDate, z.date().optional());

const requiredIsoDateSchema = (message: string) => z.preprocess(parseIsoDate, z.date({ error: message }));

// ============================================================
// Insert / Update schemas
// ============================================================

export const insertUserSchema = createInsertSchema(users).omit({
  id: true,
  createdAt: true,
  lastLogin: true,
});

export const insertPropertySchema = createInsertSchema(properties)
  .omit({
    id: true,
    createdAt: true,
    updatedAt: true,
  })
  .extend({
    photoUrls: z.array(z.string().trim().min(1)).max(10).optional().nullable(),
  });

export const updatePropertySchema = insertPropertySchema.partial();

export const insertUnitSchema = createInsertSchema(units).omit({
  id: true,
});

export const insertLeaseSchema = createInsertSchema(leases)
  .omit({
    id: true,
    createdAt: true,
    updatedAt: true,
  })
  .extend({
    // FIX (6): accept ISO date strings safely for lease boundaries.
    startDate: requiredIsoDateSchema("startDate is required"),
    endDate: isoDateSchema.nullable(),
    signedAt: isoDateSchema.nullable(),
    noticeGivenAt: isoDateSchema.nullable(),
    terminatedAt: isoDateSchema.nullable(),
    rentAmount: positiveMoneySchema,
    depositAmount: optionalNonNegativeMoneySchema,
  });

export const updateLeaseSchema = insertLeaseSchema.partial();

export const insertMaintenanceRequestSchema = createInsertSchema(maintenanceRequests).omit({
  id: true,
  createdAt: true,
  closedAt: true,
  updatedAt: true,
  updatedBy: true,
  startedAt: true,
  completedAt: true,
}).extend({
  photos: z.array(z.string().trim().min(1).max(2000)).max(5).optional().nullable(),
});

export const updateMaintenanceRequestSchema = z.object({
  status: z.enum(["open", "in_progress", "scheduled", "completed", "closed"]).optional(),
  assignedTo: z.string().optional().nullable(),
  priority: z.enum(["low", "medium", "high"]).optional(),
  // FIX (6): parse ISO JSON dates safely into Date instances.
  scheduledDate: isoDateSchema.nullable(),
  scheduledEndDate: isoDateSchema.nullable(),
  startedAt: isoDateSchema.nullable(),
  estimatedCost: optionalNonNegativeMoneySchema,
  actualCost: optionalNonNegativeMoneySchema,
  completionNotes: z.string().optional().nullable(),
  closedAt: isoDateSchema.nullable(),
  completedAt: isoDateSchema.nullable(),
  title: z.string().optional(),
  description: z.string().optional(),
  category: z.string().optional(),
  location: z.string().optional().nullable(),
});

export const insertPaymentSchema = createInsertSchema(payments)
  .omit({
    id: true,
    paymentDate: true,
    verifiedAt: true,
    verifiedBy: true,
    updatedAt: true,
  })
  .extend({
    // FIX (2): require a canonical YYYY-MM period on new payment records.
    period: canonicalPeriodSchema,
    // FIX (2): accept ISO date strings safely for the optional due date.
    dueDate: isoDateSchema.nullable(),
    amount: positiveMoneySchema,
    paidAmount: optionalNonNegativeMoneySchema,
    balanceBefore: optionalNonNegativeMoneySchema,
    balanceAfter: optionalNonNegativeMoneySchema,
  });

export const updatePaymentSchema = z.object({
  status: z.enum(["pending", "completed", "failed"]).optional(),
  paymentMethod: z.enum(["card", "bank_transfer", "cash", "other"]).optional(),
  reference: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
  paidAmount: optionalNonNegativeMoneySchema,
  balanceBefore: optionalNonNegativeMoneySchema,
  balanceAfter: optionalNonNegativeMoneySchema,
  dueDate: isoDateSchema.nullable(),
});

export const kycReviewSchema = z.object({
  approve: z.boolean(),
  reason: z.string().trim().optional(),
});

export const insertExpenseSchema = createInsertSchema(expenses)
  .omit({
    id: true,
    createdAt: true,
  })
  .extend({
    // FIX (6): accept ISO date strings safely.
    expenseDate: requiredIsoDateSchema("expenseDate is required"),
    amount: positiveMoneySchema,
  });

export const updateExpenseSchema = insertExpenseSchema.partial();

export const insertMessageSchema = createInsertSchema(messages).omit({
  id: true,
  createdAt: true,
});

export const insertNotificationSchema = createInsertSchema(notifications).omit({
  id: true,
  createdAt: true,
});

export const insertPropertyStaffAssignmentSchema = createInsertSchema(propertyStaffAssignments).omit({
  id: true,
  createdAt: true,
});

/**
 * Payload for POST /api/properties/:propertyId/maintenance-staff. `name` is
 * only used if a new maintenance_staff account needs to be created for the
 * given email — ignored when linking an existing account.
 */
export const addPropertyStaffSchema = z.object({
  email: z.string().trim().email("a valid staff email is required"),
  name: z.string().trim().min(1).optional(),
});

// ============================================================
// Types
// ============================================================

export type User = typeof users.$inferSelect;
export type InsertUser = z.infer<typeof insertUserSchema>;
export type Property = typeof properties.$inferSelect;
export type InsertProperty = z.infer<typeof insertPropertySchema>;
export type UpdateProperty = z.infer<typeof updatePropertySchema>;
export type Unit = typeof units.$inferSelect;
export type InsertUnit = z.infer<typeof insertUnitSchema>;
export type Lease = typeof leases.$inferSelect;
export type InsertLease = z.infer<typeof insertLeaseSchema>;
export type UpdateLease = z.infer<typeof updateLeaseSchema>;
export type MaintenanceRequest = typeof maintenanceRequests.$inferSelect;
export type InsertMaintenanceRequest = z.infer<typeof insertMaintenanceRequestSchema>;
export type UpdateMaintenanceRequest = z.infer<typeof updateMaintenanceRequestSchema>;
export type Expense = typeof expenses.$inferSelect;
export type InsertExpense = z.infer<typeof insertExpenseSchema>;
export type UpdateExpense = z.infer<typeof updateExpenseSchema>;
export type Payment = typeof payments.$inferSelect;
export type InsertPayment = z.infer<typeof insertPaymentSchema>;
export type UpdatePayment = z.infer<typeof updatePaymentSchema>;
export type Message = typeof messages.$inferSelect;
export type InsertMessage = z.infer<typeof insertMessageSchema>;
export type Notification = typeof notifications.$inferSelect;
export type InsertNotification = z.infer<typeof insertNotificationSchema>;
export type PropertyStaffAssignment = typeof propertyStaffAssignments.$inferSelect;
export type InsertPropertyStaffAssignment = z.infer<typeof insertPropertyStaffAssignmentSchema>;
export type AddPropertyStaffInput = z.infer<typeof addPropertyStaffSchema>;

// ============================================================
// Financial summary types — exact frontend contract
// ============================================================

export interface FinancialPeriodLabel {
  /** ISO date string: first day of month */
  start: string;
  /** ISO date string: last day of month */
  end: string;
  /** Human label e.g. "January 2024" */
  label: string;
}

export interface FinancialTotals {
  collectedRent: number;
  expectedRent: number;
  outstandingBalance: number;
  operatingExpenses: number;
  maintenanceCosts: number;
  netOperatingIncome: number;
}

export interface FinancialOccupancy {
  totalUnits: number;
  occupiedUnits: number;
  rate: number; // 0-100
}

export interface PropertyFinancialRow {
  propertyId: string;
  propertyName: string;
  propertyType: string;
  totalUnits: number;
  occupiedUnits: number;
  collectedRent: number;
  expectedRent: number;
  outstandingBalance: number;
  operatingExpenses: number;
  maintenanceCosts: number;
  netOperatingIncome: number;
}

export interface FinancialActivityItem {
  id: string;
  type: "payment" | "expense" | "maintenance" | "lease";
  title: string;
  description: string;
  amount?: number;
  date: string;
  isDemo: boolean;
}

export interface FinancialSummary {
  source: "persisted";
  period: FinancialPeriodLabel;
  previousPeriod: FinancialPeriodLabel;
  totals: FinancialTotals;
  previousTotals: FinancialTotals;
  occupancy: FinancialOccupancy;
  properties: PropertyFinancialRow[];
  recentActivity: FinancialActivityItem[];
  isDemo: boolean;
}

// Legacy alias — kept so existing callers that destructure current/previous still compile
/** @deprecated Use FinancialSummary */
export interface FinancialPeriodData {
  collectedRent: number;
  expectedRent: number;
  outstandingBalance: number;
  operatingExpenses: number;
  maintenanceCosts: number;
  netOperatingIncome: number;
  occupancy: number;
}
