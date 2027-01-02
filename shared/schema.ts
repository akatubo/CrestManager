import { propertyFields } from "./property.js";
import type { BuildingType, Facility, State } from "./places.js";
import { sql, relations } from "drizzle-orm";
import { primaryKey, pgTable, pgView, text, varchar, timestamp, decimal, integer, boolean, json, jsonb, uniqueIndex, index, customType, date, bigint, type AnyPgColumn } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { CATEGORIES, type Category, type Ledgers, type Transaction } from "./hotel.js";
import type { Answers } from "./application.js";
import type { Instalment } from "./rent.js";
import type { Permissions, Reports, TeamRole } from "./team.js";

// Users table
export const users = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  phone: text("phone"),
  role: text("role", { enum: ["property_manager", "tenant", "maintenance_staff", "landlord", "portfolio_staff"] }).notNull(),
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
  // The area or estate, such as Bodija. May be blank.
  region: text("region").notNull(),
  city: text("city"),
  state: text("state").$type<State>(),
  landmark: text("landmark"),
  buildingType: text("building_type").$type<BuildingType>(),
  floors: integer("floors"),
  yearBuilt: integer("year_built"),
  facilities: jsonb("facilities").$type<Facility[]>().default([]).notNull(),
  // Someone at the property to call. Tenants there can see this.
  caretakerName: text("caretaker_name"),
  caretakerPhone: text("caretaker_phone"),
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
  rentAmount: decimal("rent_amount", { precision: 14, scale: 2 }).notNull(),
  leaseStart: timestamp("lease_start"),
  leaseEnd: timestamp("lease_end"),
  // How this unit is let. Set per unit so one building can mix all three.
  rentalType: text("rental_type", { enum: ["tenancy", "shortlet", "hotel"] }).default("tenancy").notNull(),
});

/**
 * Terms between a manager and a landlord. Confirmed rows are never edited; new
 * terms are a new row, and each lease keeps the terms it started under.
 */
export const managementAgreements = pgTable("management_agreements", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  landlordId: varchar("landlord_id").references(() => users.id).notNull(),
  managerId: varchar("manager_id").references(() => users.id).notNull(),
  status: text("status", { enum: ["proposed", "confirmed", "declined"] }).default("proposed").notNull(),
  startDate: date("start_date").notNull(),
  defaultCollector: text("default_collector", { enum: ["manager", "landlord"] }).notNull(),
  tenancyFeePercent: decimal("tenancy_fee_percent", { precision: 5, scale: 2 }).default("5").notNull(),
  tenancyFeeFixed: decimal("tenancy_fee_fixed", { precision: 14, scale: 2 }).default("0").notNull(),
  shortletFeePercent: decimal("shortlet_fee_percent", { precision: 5, scale: 2 }).default("5").notNull(),
  shortletFeeFixed: decimal("shortlet_fee_fixed", { precision: 14, scale: 2 }).default("0").notNull(),
  hotelFeePercent: decimal("hotel_fee_percent", { precision: 5, scale: 2 }).default("5").notNull(),
  hotelFeeFixed: decimal("hotel_fee_fixed", { precision: 14, scale: 2 }).default("0").notNull(),
  notes: text("notes"),
  proposedBy: varchar("proposed_by").references(() => users.id).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  decidedBy: varchar("decided_by").references(() => users.id),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
}, (table) => ({
  oneProposal: uniqueIndex("management_agreements_one_proposal_uniq")
    .on(table.landlordId, table.managerId).where(sql`${table.status} = 'proposed'`),
  pairIdx: index("management_agreements_pair_idx").on(table.landlordId, table.managerId, table.startDate),
}));

/** Exceptions to an agreement's default collector, for a property or one unit. */
export const agreementCollectors = pgTable("agreement_collectors", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  agreementId: varchar("agreement_id").references(() => managementAgreements.id, { onDelete: "cascade" }).notNull(),
  propertyId: varchar("property_id").references(() => properties.id).notNull(),
  unitId: varchar("unit_id").references(() => units.id),
  collector: text("collector", { enum: ["manager", "landlord"] }).notNull(),
}, (table) => ({
  scopeUnique: uniqueIndex("agreement_collectors_scope_uniq")
    .on(table.agreementId, table.propertyId, sql`COALESCE(${table.unitId}, '')`),
}));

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
    rentAmount: decimal("rent_amount", { precision: 14, scale: 2 }).notNull(),
    depositAmount: decimal("deposit_amount", { precision: 14, scale: 2 }),
    status: text("status", {
      // "upcoming" is an approved renewal that hasn't started. Only renewals.ts sets it.
      enum: ["draft", "upcoming", "active", "notice_given", "expired", "terminated"],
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
    // rentAmount is due once per this period; for "custom" it is the total.
    rentFrequency: text("rent_frequency", {
      enum: ["monthly", "quarterly", "biannual", "annual", "custom"],
    }).default("monthly").notNull(),
    agreementId: varchar("agreement_id").references(() => managementAgreements.id),
  },
  (table) => ({
    unitActiveNoticeUnique: uniqueIndex("leases_unit_active_notice_uniq")
      .on(table.unitId)
      .where(sql`${table.status} IN ('active', 'notice_given')`),
  }),
);

/** A new term for a lease, prepared before the current one ends. */
export const leaseRenewals = pgTable("lease_renewals", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  leaseId: varchar("lease_id").references(() => leases.id, { onDelete: "cascade" }).notNull(),
  newLeaseId: varchar("new_lease_id").references(() => leases.id, { onDelete: "cascade" }),
  status: text("status", { enum: ["pending", "approved", "started", "rejected", "cancelled"] }).default("pending").notNull(),
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  rentAmount: decimal("rent_amount", { precision: 14, scale: 2 }).notNull(),
  rentFrequency: text("rent_frequency", { enum: ["monthly", "quarterly", "biannual", "annual", "custom"] }).notNull(),
  instalments: jsonb("instalments").$type<Instalment[]>().notNull(),
  depositAmount: decimal("deposit_amount", { precision: 14, scale: 2 }),
  document: text("document").notNull(),
  proposedBy: varchar("proposed_by").references(() => users.id).notNull(),
  decidedBy: varchar("decided_by").references(() => users.id),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  reason: text("reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  openUnique: uniqueIndex("lease_renewals_open_uniq").on(table.leaseId).where(sql`${table.status} IN ('pending', 'approved', 'started')`),
}));

export const leaseSignatures = pgTable("lease_signatures", {
  renewalId: varchar("renewal_id").references(() => leaseRenewals.id, { onDelete: "cascade" }).notNull(),
  party: text("party", { enum: ["landlord", "tenant"] }).notNull(),
  userId: varchar("user_id").references(() => users.id).notNull(),
  name: text("name").notNull(),
  fingerprint: text("fingerprint").notNull(),
  signedAt: timestamp("signed_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({ pk: primaryKey({ columns: [table.renewalId, table.party] }) }));

/** Someone being checked before they get an account, a lease or any rent. */
export const tenantApplications = pgTable("tenant_applications", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  propertyId: varchar("property_id").references(() => properties.id, { onDelete: "cascade" }).notNull(),
  unitId: varchar("unit_id").references(() => units.id, { onDelete: "cascade" }).notNull(),
  status: text("status", { enum: ["invited", "changes", "submitted", "approved", "rejected", "cancelled", "expired"] }).default("invited").notNull(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  phone: text("phone"),
  startDate: date("start_date").notNull(),
  endDate: date("end_date"),
  rentAmount: decimal("rent_amount", { precision: 14, scale: 2 }).notNull(),
  rentFrequency: text("rent_frequency", { enum: ["monthly", "quarterly", "biannual", "annual", "custom"] }).notNull(),
  instalments: jsonb("instalments").$type<Instalment[]>().default([]).notNull(),
  depositAmount: decimal("deposit_amount", { precision: 14, scale: 2 }),
  linkVersion: integer("link_version").default(1).notNull(),
  linkExpiresAt: timestamp("link_expires_at", { withTimezone: true }).notNull(),
  remindedAt: timestamp("reminded_at", { withTimezone: true }),
  consentAt: timestamp("consent_at", { withTimezone: true }),
  consentVersion: text("consent_version"),
  details: jsonb("details").$type<Answers>().default({}).notNull(),
  submittedAt: timestamp("submitted_at", { withTimezone: true }),
  corrections: integer("corrections").default(0).notNull(),
  requestNote: text("request_note"),
  identitySessions: jsonb("identity_sessions").$type<string[]>().default([]).notNull(),
  identityStatus: text("identity_status"),
  invitedBy: varchar("invited_by").references(() => users.id, { onDelete: "set null" }),
  decidedBy: varchar("decided_by").references(() => users.id, { onDelete: "set null" }),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  decisionReason: text("decision_reason"),
  overrideReason: text("override_reason"),
  reviewRequestedAt: timestamp("review_requested_at", { withTimezone: true }),
  reviewMessage: text("review_message"),
  tenantId: varchar("tenant_id").references(() => users.id, { onDelete: "set null" }),
  leaseId: varchar("lease_id").references(() => leases.id, { onDelete: "set null" }),
  closedAt: timestamp("closed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  openUnique: uniqueIndex("tenant_applications_open_uniq").on(table.unitId).where(sql`${table.status} IN ('invited', 'changes', 'submitted')`),
}));

/** An applicant's documents. Private, like kyc_documents. */
export const applicationFiles = pgTable("application_files", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  applicationId: varchar("application_id").references(() => tenantApplications.id, { onDelete: "cascade" }).notNull(),
  kind: text("kind", { enum: ["id_front", "id_back", "selfie", "employment", "registration", "bank_statement"] }).notNull(),
  contentType: text("content_type").notNull(),
  size: integer("size").notNull(),
  data: bytea("data").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const applicationChecks = pgTable("application_checks", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  applicationId: varchar("application_id").references(() => tenantApplications.id, { onDelete: "cascade" }).notNull(),
  kind: text("kind", { enum: ["identity", "work", "guarantor"] }).notNull(),
  result: text("result", { enum: ["passed", "failed", "review"] }).notNull(),
  details: jsonb("details").$type<Record<string, unknown>>().default({}).notNull(),
  note: text("note"),
  checkedBy: varchar("checked_by").references(() => users.id, { onDelete: "set null" }),
  replacedAt: timestamp("replaced_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Rent due dates. Leases without rows here are billed month by month. */
export const rentInstalments = pgTable("rent_instalments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  leaseId: varchar("lease_id").references(() => leases.id, { onDelete: "cascade" }).notNull(),
  sequence: integer("sequence").notNull(),
  dueDate: date("due_date").notNull(),
  periodEnd: date("period_end"),
  amount: decimal("amount", { precision: 14, scale: 2 }).notNull(),
}, (table) => ({
  sequenceUnique: uniqueIndex("rent_instalments_sequence_uniq").on(table.leaseId, table.sequence),
}));

// Payments table — extended with ledger metadata
export const payments = pgTable(
  "payments",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: varchar("tenant_id").references(() => users.id).notNull(),
    unitId: varchar("unit_id").references(() => units.id).notNull(),
    leaseId: varchar("lease_id").references(() => leases.id),
    amount: decimal("amount", { precision: 14, scale: 2 }).notNull(),
    paymentDate: timestamp("payment_date").defaultNow().notNull(),
    paymentMethod: text("payment_method", { enum: ["card", "bank_transfer", "cash", "other"] }).notNull(),
    status: text("status", { enum: ["pending", "completed", "failed"] }).default("pending").notNull(),
    reference: text("reference"),
    period: text("period").notNull(), // canonical YYYY-MM for new records
    dueDate: timestamp("due_date"),
    paidAmount: decimal("paid_amount", { precision: 14, scale: 2 }),
    balanceBefore: decimal("balance_before", { precision: 14, scale: 2 }),
    balanceAfter: decimal("balance_after", { precision: 14, scale: 2 }),
    notes: text("notes"),
    isDemo: boolean("is_demo").default(false).notNull(),
    recordedBy: varchar("recorded_by").references(() => users.id),
    verifiedAt: timestamp("verified_at"),
    verifiedBy: varchar("verified_by").references(() => users.id),
    updatedAt: timestamp("updated_at"),
    instalmentId: varchar("instalment_id").references(() => rentInstalments.id),
    reversedAt: timestamp("reversed_at"),
    reversedBy: varchar("reversed_by").references(() => users.id),
    reversalReason: text("reversal_reason"),
    enteredBy: varchar("entered_by").references(() => users.id),
  },
  (table) => ({
    instalmentIdx: index("payments_instalment_idx").on(table.instalmentId),
    tenantUnitPeriodUnique: uniqueIndex("payments_tenant_unit_period_non_failed_uniq")
      .on(table.tenantId, table.unitId, table.period)
      .where(sql`${table.status} <> 'failed' AND ${table.instalmentId} IS NULL`),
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
  estimatedCost: decimal("estimated_cost", { precision: 14, scale: 2 }),
  actualCost: decimal("actual_cost", { precision: 14, scale: 2 }),
  // Completion
  completionNotes: text("completion_notes"),
  // Audit
  updatedAt: timestamp("updated_at"),
  updatedBy: varchar("updated_by").references(() => users.id),
  // The landlord's approval of estimatedCost. Work can't start above it.
  approvedCost: decimal("approved_cost", { precision: 14, scale: 2 }),
  costApprovedBy: varchar("cost_approved_by").references(() => users.id),
  costApprovedAt: timestamp("cost_approved_at"),
  // Set on the cleaning job created when a shortlet guest leaves.
  bookingId: varchar("booking_id").references((): AnyPgColumn => bookings.id),
  // The company is still checking an estimate a staff member entered. The landlord isn't asked until it has.
  costChecking: boolean("cost_checking").default(false).notNull(),
  costEnteredBy: varchar("cost_entered_by").references(() => users.id),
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
  amount: decimal("amount", { precision: 14, scale: 2 }).notNull(),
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
  // "checking" waits for the company; "pending" waits for the landlord.
  status: text("status", { enum: ["checking", "pending", "approved", "rejected", "voided"] }).default("pending").notNull(),
  paidFrom: text("paid_from", { enum: ["manager", "landlord"] }), // null on older records
  decidedAt: timestamp("decided_at"),
  decisionReason: text("decision_reason"),
  enteredBy: varchar("entered_by").references(() => users.id), // the staff member who recorded it
  checkedBy: varchar("checked_by").references(() => users.id), // who let a staff entry through to the landlord
});

/**
 * Append-only (a trigger rejects UPDATE and DELETE). managerOwes is the change
 * in what the manager owes the landlord; negative means the landlord owes more.
 */
export const ledgerEntries = pgTable("ledger_entries", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  position: bigint("position", { mode: "number" }).generatedAlwaysAsIdentity(),
  landlordId: varchar("landlord_id").references(() => users.id).notNull(),
  managerId: varchar("manager_id").references(() => users.id),
  propertyId: varchar("property_id").references(() => properties.id),
  unitId: varchar("unit_id").references(() => units.id),
  leaseId: varchar("lease_id").references(() => leases.id),
  instalmentId: varchar("instalment_id").references(() => rentInstalments.id),
  bookingId: varchar("booking_id").references((): AnyPgColumn => bookings.id),
  agreementId: varchar("agreement_id").references(() => managementAgreements.id),
  entryDate: date("entry_date").notNull(),
  kind: text("kind", { enum: ["income", "percent_fee", "fixed_fee", "expense", "settlement", "cleaning", "manager_cleaning", "deposit_kept"] }).notNull(),
  amount: decimal("amount", { precision: 14, scale: 2 }).notNull(),
  heldBy: text("held_by", { enum: ["manager", "landlord"] }),
  managerOwes: decimal("manager_owes", { precision: 14, scale: 2 }).notNull(),
  description: text("description").notNull(),
  sourceType: text("source_type", { enum: ["payment", "expense", "settlement", "booking", "hotel_payout"] }).notNull(),
  sourceId: varchar("source_id").notNull(),
  reversalOf: varchar("reversal_of").unique("ledger_entries_reversal_of_key").references((): AnyPgColumn => ledgerEntries.id),
  createdBy: varchar("created_by").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  sourceUnique: uniqueIndex("ledger_entries_source_uniq")
    .on(table.kind, table.sourceType, table.sourceId).where(sql`${table.reversalOf} IS NULL`),
  pairIdx: index("ledger_entries_pair_idx").on(table.landlordId, table.managerId, table.entryDate),
  instalmentIdx: index("ledger_entries_instalment_idx").on(table.instalmentId),
  bookingIdx: index("ledger_entries_booking_idx").on(table.bookingId),
}));

/** Money passed between manager and landlord. Counts once the receiver confirms. */
export const settlements = pgTable("settlements", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  landlordId: varchar("landlord_id").references(() => users.id).notNull(),
  managerId: varchar("manager_id").references(() => users.id).notNull(),
  paidBy: text("paid_by", { enum: ["manager", "landlord"] }).notNull(),
  amount: decimal("amount", { precision: 14, scale: 2 }).notNull(),
  paidOn: date("paid_on").notNull(),
  reference: text("reference"),
  status: text("status", { enum: ["pending", "confirmed", "rejected"] }).default("pending").notNull(),
  recordedBy: varchar("recorded_by").references(() => users.id).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  decidedBy: varchar("decided_by").references(() => users.id),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
}, (table) => ({ pairIdx: index("settlements_pair_idx").on(table.landlordId, table.managerId) }));

export const feeInvoices = pgTable("fee_invoices", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  number: integer("number").generatedAlwaysAsIdentity().unique("fee_invoices_number_key"),
  landlordId: varchar("landlord_id").references(() => users.id).notNull(),
  managerId: varchar("manager_id").references(() => users.id).notNull(),
  total: decimal("total", { precision: 14, scale: 2 }).notNull(),
  issuedOn: date("issued_on").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({ pairIdx: index("fee_invoices_pair_idx").on(table.landlordId, table.managerId) }));

/** The primary key is what stops one fee being invoiced twice. */
export const feeInvoiceItems = pgTable("fee_invoice_items", {
  ledgerEntryId: varchar("ledger_entry_id").primaryKey().references(() => ledgerEntries.id),
  invoiceId: varchar("invoice_id").references(() => feeInvoices.id, { onDelete: "cascade" }).notNull(),
}, (table) => ({ invoiceIdx: index("fee_invoice_items_invoice_idx").on(table.invoiceId) }));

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

// ------------------------------------------------------------
// Shortlets
// ------------------------------------------------------------

const money = (name: string) => decimal(name, { precision: 14, scale: 2 });

/** The unit's rentAmount is its nightly rate. Units without a row use the defaults. */
export const shortletSettings = pgTable("shortlet_settings", {
  unitId: varchar("unit_id").primaryKey().references(() => units.id, { onDelete: "cascade" }),
  weeklyRate: money("weekly_rate"),
  weekendRate: money("weekend_rate"),
  cleaningFee: money("cleaning_fee").default("0").notNull(),
  cleaningFeeTo: text("cleaning_fee_to", { enum: ["manager", "landlord"] }).default("manager").notNull(),
  deposit: money("deposit").default("0").notNull(),
  minNights: integer("min_nights").default(1).notNull(),
  maxGuests: integer("max_guests").default(2).notNull(),
  checkInTime: text("check_in_time").default("14:00").notNull(),
  checkOutTime: text("check_out_time").default("12:00").notNull(),
  cleanerId: varchar("cleaner_id").references(() => users.id),
});

/** A unit's calendar on another site. importUrl is theirs, exportToken is ours. */
export const calendarFeeds = pgTable("calendar_feeds", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  unitId: varchar("unit_id").references(() => units.id, { onDelete: "cascade" }).notNull(),
  source: text("source", { enum: ["airbnb", "booking_com"] }).notNull(),
  importUrl: text("import_url"),
  exportToken: varchar("export_token").notNull().unique("calendar_feeds_export_token_key"),
  lastTriedAt: timestamp("last_tried_at", { withTimezone: true }),
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
  lastError: text("last_error"),
  conflicts: jsonb("conflicts").$type<{ uid: string; checkIn: string; checkOut: string }[]>().default([]).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  unitSource: uniqueIndex("calendar_feeds_unit_id_source_key").on(table.unitId, table.source),
}));

/** A guest's stay, or dates closed for repairs or the owner. */
export const bookings = pgTable("bookings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  unitId: varchar("unit_id").references(() => units.id).notNull(),
  propertyId: varchar("property_id").references(() => properties.id).notNull(),
  kind: text("kind", { enum: ["guest", "block"] }).default("guest").notNull(),
  status: text("status", { enum: ["booked", "checked_in", "checked_out", "cancelled", "no_show"] }).default("booked").notNull(),
  checkIn: date("check_in").notNull(),
  checkOut: date("check_out").notNull(),
  guestName: text("guest_name"),
  guestPhone: text("guest_phone"),
  guestEmail: text("guest_email"),
  guests: integer("guests").default(1).notNull(),
  source: text("source", { enum: ["direct", "airbnb", "booking_com", "other"] }).default("direct").notNull(),
  sourceReference: text("source_reference"),
  // What the guest pays, or for Airbnb and similar, what the site pays out.
  accommodation: money("accommodation").default("0").notNull(),
  cleaningFee: money("cleaning_fee").default("0").notNull(),
  cleaningFeeTo: text("cleaning_fee_to", { enum: ["manager", "landlord"] }).default("manager").notNull(),
  deposit: money("deposit").default("0").notNull(),
  notes: text("notes"),
  agreementId: varchar("agreement_id").references(() => managementAgreements.id),
  feedId: varchar("feed_id").references(() => calendarFeeds.id, { onDelete: "set null" }),
  externalUid: text("external_uid"),
  cancelReason: text("cancel_reason"),
  cancelledBySync: boolean("cancelled_by_sync").default(false).notNull(),
  createdBy: varchar("created_by").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  unitIdx: index("bookings_unit_idx").on(table.unitId, table.checkIn),
  propertyIdx: index("bookings_property_idx").on(table.propertyId, table.checkIn),
  feedUid: uniqueIndex("bookings_feed_uid_uniq").on(table.feedId, table.externalUid),
}));

/** One row per night. The primary key is what makes a double booking impossible. */
export const bookingNights = pgTable("booking_nights", {
  unitId: varchar("unit_id").references(() => units.id).notNull(),
  night: date("night").notNull(),
  bookingId: varchar("booking_id").references(() => bookings.id, { onDelete: "cascade" }).notNull(),
}, (table) => ({
  pk: primaryKey({ name: "booking_nights_pkey", columns: [table.unitId, table.night] }),
  bookingIdx: index("booking_nights_booking_idx").on(table.bookingId),
}));

/** Guest money. Deposits are held for the guest, so they are not income. */
export const bookingMoney = pgTable("booking_money", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  bookingId: varchar("booking_id").references(() => bookings.id).notNull(),
  type: text("type", { enum: ["payment", "refund", "deposit", "deposit_return", "deposit_keep"] }).notNull(),
  status: text("status", { enum: ["checking", "completed", "pending", "rejected", "reversed"] }).default("completed").notNull(),
  amount: money("amount").notNull(),
  accommodation: money("accommodation").default("0").notNull(),
  cleaning: money("cleaning").default("0").notNull(),
  heldBy: text("held_by", { enum: ["manager", "landlord"] }),
  method: text("method", { enum: ["card", "bank_transfer", "cash", "other"] }),
  reference: text("reference"),
  paidOn: date("paid_on").notNull(),
  reason: text("reason"),
  recordedBy: varchar("recorded_by").references(() => users.id).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  decidedBy: varchar("decided_by").references(() => users.id),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  decisionReason: text("decision_reason"),
  enteredBy: varchar("entered_by").references(() => users.id),
  checkedBy: varchar("checked_by").references(() => users.id),
}, (table) => ({
  bookingIdx: index("booking_money_booking_idx").on(table.bookingId),
}));

export type ShortletSettings = typeof shortletSettings.$inferSelect;
export type CalendarFeed = typeof calendarFeeds.$inferSelect;
export type Booking = typeof bookings.$inferSelect;
export type BookingMoney = typeof bookingMoney.$inferSelect;

// ------------------------------------------------------------
// Hotels
// ------------------------------------------------------------

/** What each of a hotel's transaction codes means. */
export const hotelCodes = pgTable("hotel_codes", {
  propertyId: varchar("property_id").references(() => properties.id, { onDelete: "cascade" }).notNull(),
  code: text("code").notNull(),
  description: text("description").notNull(),
  category: text("category", { enum: Object.keys(CATEGORIES) as [Category, ...Category[]] }).notNull(),
}, (table) => ({ pk: primaryKey({ name: "hotel_codes_pkey", columns: [table.propertyId, table.code] }) }));

/** A day's totals from the hotel's own system. For reporting only: nobody owes anything because of them. */
export const hotelDays = pgTable("hotel_days", {
  propertyId: varchar("property_id").references(() => properties.id, { onDelete: "cascade" }).notNull(),
  day: date("day").notNull(),
  rooms: integer("rooms").notNull(),
  outOfOrder: integer("out_of_order").default(0).notNull(),
  sold: integer("sold").notNull(),
  roomRevenue: money("room_revenue").notNull(),
  arrivals: integer("arrivals"),
  departures: integer("departures"),
  stayovers: integer("stayovers"),
  noShows: integer("no_shows"),
  cancellations: integer("cancellations"),
  transactions: jsonb("transactions").$type<Transaction[]>(),
  ledgers: jsonb("ledgers").$type<Ledgers>(),
  updatedBy: varchar("updated_by").references(() => users.id),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({ pk: primaryKey({ name: "hotel_days_pkey", columns: [table.propertyId, table.day] }) }));

/** Money the hotel paid over. amount is revenue less the hotel's deductions. */
export const hotelPayouts = pgTable("hotel_payouts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  propertyId: varchar("property_id").references(() => properties.id).notNull(),
  periodFrom: date("period_from").notNull(),
  periodTo: date("period_to").notNull(),
  paidOn: date("paid_on").notNull(),
  revenue: money("revenue").notNull(),
  deductions: money("deductions").default("0").notNull(),
  deductionsNote: text("deductions_note"),
  amount: money("amount").notNull(),
  heldBy: text("held_by", { enum: ["manager", "landlord"] }),
  reference: text("reference"),
  status: text("status", { enum: ["completed", "reversed"] }).default("completed").notNull(),
  recordedBy: varchar("recorded_by").references(() => users.id).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  reversedBy: varchar("reversed_by").references(() => users.id),
  reversedAt: timestamp("reversed_at", { withTimezone: true }),
  reversalReason: text("reversal_reason"),
}, (table) => ({ propertyIdx: index("hotel_payouts_property_idx").on(table.propertyId, table.periodFrom) }));

export type HotelDay = typeof hotelDays.$inferSelect;
export type HotelPayout = typeof hotelPayouts.$inferSelect;

/** Devices that asked for phone notifications. One row per browser. */
export const pushSubscriptions = pgTable("push_subscriptions", {
  endpoint: text("endpoint").primaryKey(),
  userId: varchar("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  userIdx: index("push_subscriptions_user_idx").on(table.userId),
}));

// ------------------------------------------------------------
// A company's staff
// ------------------------------------------------------------

/** An authenticator app used at sign-in. It counts once confirmedAt is set. See server/two-factor.ts. */
export const twoFactor = pgTable("two_factor", {
  userId: varchar("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  secret: text("secret").notNull(), // encrypted
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
  lastStep: integer("last_step").default(0).notNull(), // so a code can't be used twice
  recoveryCodes: jsonb("recovery_codes").$type<string[]>().default([]).notNull(), // hashed
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Staff of a property manager's company. Their user role is portfolio_staff. */
export const teamMembers = pgTable("team_members", {
  userId: varchar("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  companyId: varchar("company_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  role: text("role").$type<TeamRole>().notNull(),
  permissions: jsonb("permissions").$type<Permissions>().notNull(),
  reports: jsonb("reports").$type<Reports>().notNull(),
  confirmLimit: decimal("confirm_limit", { precision: 14, scale: 2 }).default("0").notNull(),
  status: text("status", { enum: ["active", "suspended"] }).default("active").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({ companyIdx: index("team_members_company_idx").on(table.companyId) }));

export const portfolios = pgTable("portfolios", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  companyId: varchar("company_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  name: text("name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({ nameUnique: uniqueIndex("portfolios_name_uniq").on(table.companyId, sql`lower(${table.name})`) }));

export const portfolioProperties = pgTable("portfolio_properties", {
  portfolioId: varchar("portfolio_id").references(() => portfolios.id, { onDelete: "cascade" }).notNull(),
  propertyId: varchar("property_id").references(() => properties.id, { onDelete: "cascade" }).notNull(),
}, (table) => ({ pk: primaryKey({ columns: [table.portfolioId, table.propertyId] }) }));

/** One portfolio or one property given to one person. */
export const teamAssignments = pgTable("team_assignments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").references(() => teamMembers.userId, { onDelete: "cascade" }).notNull(),
  portfolioId: varchar("portfolio_id").references(() => portfolios.id, { onDelete: "cascade" }),
  propertyId: varchar("property_id").references(() => properties.id, { onDelete: "cascade" }),
}, (table) => ({
  portfolioUnique: uniqueIndex("team_assignments_portfolio_uniq").on(table.userId, table.portfolioId).where(sql`${table.portfolioId} IS NOT NULL`),
  propertyUnique: uniqueIndex("team_assignments_property_uniq").on(table.userId, table.propertyId).where(sql`${table.propertyId} IS NOT NULL`),
}));

/** Every property each active staff member can reach. Defined in the migration. */
export const teamAccess = pgView("team_access", {
  userId: varchar("user_id").notNull(),
  companyId: varchar("company_id").notNull(),
  propertyId: varchar("property_id").notNull(),
}).existing();

/** Who answers for a property. Only counts while they can still reach it. */
export const propertyLeads = pgTable("property_leads", {
  propertyId: varchar("property_id").primaryKey().references(() => properties.id, { onDelete: "cascade" }),
  userId: varchar("user_id").references(() => teamMembers.userId, { onDelete: "cascade" }).notNull(),
});

export const companySettings = pgTable("company_settings", {
  companyId: varchar("company_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  copyAlerts: boolean("copy_alerts").default(true).notNull(),
});

/** Append-only, by the same kind of trigger as the ledger. */
export const activityLog = pgTable("activity_log", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  companyId: varchar("company_id").references(() => users.id).notNull(),
  actorId: varchar("actor_id").references(() => users.id).notNull(),
  actorName: text("actor_name").notNull(),
  propertyId: varchar("property_id").references(() => properties.id),
  action: text("action").notNull(),
  detail: text("detail"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({ companyIdx: index("activity_log_company_idx").on(table.companyId, table.id) }));

export type TeamMember = typeof teamMembers.$inferSelect;

/** Reminders already sent, so nobody is reminded twice. */
export const rentReminders = pgTable("rent_reminders", {
  key: text("key").primaryKey(),
  sentAt: timestamp("sent_at", { withTimezone: true }).defaultNow().notNull(),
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

/** Naira with at most two decimals, small enough for numeric(14,2). */
const MONEY_REGEX = /^\d{1,12}(\.\d{1,2})?$/;
export const positiveMoneySchema = z.string().trim().refine(
  (value) => MONEY_REGEX.test(value) && Number(value) > 0,
  "Enter an amount above zero, with no more than two decimals",
);
export const nonNegativeMoneySchema = z.string().trim().regex(MONEY_REGEX, "Enter an amount of zero or more, with no more than two decimals");

/** A real calendar date as YYYY-MM-DD. */
export const calendarDateSchema = z.string().refine((value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}, "Enter a valid date");

export const optionalNonNegativeMoneySchema = z.preprocess(
  (value) => (value === "" ? undefined : value),
  nonNegativeMoneySchema.optional().nullable(),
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
    ...propertyFields,
    photoUrls: z.array(z.string().trim().min(1)).max(10).optional().nullable(),
  });

export const updatePropertySchema = insertPropertySchema.partial();

export const insertUnitSchema = createInsertSchema(units).omit({
  id: true,
}).extend({ rentAmount: positiveMoneySchema });

export const insertLeaseSchema = createInsertSchema(leases)
  .omit({
    agreementId: true,
    rentFrequency: true,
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
    status: z.enum(["draft", "active", "notice_given", "expired", "terminated"]).optional(),
  });

const percentSchema = z.string().trim().refine(
  (value) => /^\d{1,3}(\.\d{1,2})?$/.test(value) && Number(value) <= 100,
  "Fees must be between 0% and 100%",
).default("5");

export const proposeAgreementSchema = z.object({
  counterpartyId: z.string().min(1),
  startDate: calendarDateSchema,
  defaultCollector: z.enum(["manager", "landlord"]),
  tenancyFeePercent: percentSchema,
  tenancyFeeFixed: nonNegativeMoneySchema.default("0"),
  shortletFeePercent: percentSchema,
  shortletFeeFixed: nonNegativeMoneySchema.default("0"),
  hotelFeePercent: percentSchema,
  hotelFeeFixed: nonNegativeMoneySchema.default("0"),
  notes: z.string().trim().max(2000).optional(),
  collectors: z.array(z.object({
    propertyId: z.string().min(1),
    unitId: z.string().min(1).nullish(),
    collector: z.enum(["manager", "landlord"]),
  })).max(500).default([]),
});

export const recordSettlementSchema = z.object({
  counterpartyId: z.string().min(1),
  paidBy: z.enum(["manager", "landlord"]),
  amount: positiveMoneySchema,
  paidOn: calendarDateSchema,
  reference: z.string().trim().max(200).optional(),
});

/** Rent terms sent when creating a lease. Omitting them keeps month-by-month billing. */
export const rentTermsSchema = z.object({
  rentFrequency: z.enum(["monthly", "quarterly", "biannual", "annual", "custom"]),
  instalments: z.array(z.object({ dueDate: calendarDateSchema, amount: positiveMoneySchema })).max(60).optional(),
});

export const updateLeaseSchema = insertLeaseSchema.partial();

export const insertMaintenanceRequestSchema = createInsertSchema(maintenanceRequests).omit({
  costChecking: true,
  costEnteredBy: true,
  approvedCost: true,
  costApprovedBy: true,
  costApprovedAt: true,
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
    reversedAt: true,
    reversedBy: true,
    reversalReason: true,
    enteredBy: true,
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
    status: true,
    decidedAt: true,
    decisionReason: true,
    enteredBy: true,
    checkedBy: true,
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
export type LeaseRenewal = typeof leaseRenewals.$inferSelect;
export type TenantApplication = typeof tenantApplications.$inferSelect;
export type LeaseSignature = typeof leaseSignatures.$inferSelect;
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

export type ManagementAgreement = typeof managementAgreements.$inferSelect;
export type RentInstalment = typeof rentInstalments.$inferSelect;
export type LedgerEntry = typeof ledgerEntries.$inferSelect;
export type Settlement = typeof settlements.$inferSelect;
export type FeeInvoice = typeof feeInvoices.$inferSelect;
