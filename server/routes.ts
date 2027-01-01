import express, { type Express, type RequestHandler } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage.js";
import { setupAuth, hashPassword, sanitizeUser, createInvitedAccount } from "./auth.js";
import { sendInviteEmail } from "./email.js";
import { databaseError } from "./db.js";
import * as finance from "./finance.js";
import { askForCheck, registerFinanceRoutes } from "./finance-routes.js";
import { registerAppRoutes } from "./app-routes.js";
import { registerShortletRoutes } from "./shortlet-routes.js";
import { registerHotelRoutes } from "./hotel-routes.js";
import { registerRenewalRoutes } from "./renewal-routes.js";
import { requireNoRenewal } from "./renewals.js";
import { hasOpenBookings } from "./shortlets.js";
import { lagosDate, toKobo } from "../shared/rent.js";
import multer from "multer";
import { detectImage, storePhoto, uploadsDir, NOT_AN_IMAGE } from "./uploads.js";
import {
  insertPropertySchema,
  updatePropertySchema,
  insertUnitSchema,
  insertMaintenanceRequestSchema,
  updateMaintenanceRequestSchema,
  insertPaymentSchema,
  updatePaymentSchema,
  insertMessageSchema,
  insertLeaseSchema,
  updateLeaseSchema,
  insertExpenseSchema,
  updateExpenseSchema,
  addPropertyStaffSchema,
  kycReviewSchema,
  CANONICAL_PERIOD_REGEX,
  type FinancialSummary,
  type Payment,
  type Property,
  type Unit,
} from "../shared/schema.js";
import { registerTeamRoutes } from "./team-routes.js";
import { teamGate } from "./team-access.js";
import { canMessageStaff } from "./contacts.js";
import { hiddenFromLandlord, keepContext, manages, may, sees, staffId, withinLimit } from "./team-context.js";
import { z } from "zod";
import { randomBytes } from "crypto";

// Uploads are buffered in memory so their real type can be checked from the
// bytes (see uploads.ts) before anything is stored.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB limit
  },
});

const notifyTenantOfPayment = (payment: Payment) => {
  const received = payment.status === "completed";
  const amount = `₦${Number(payment.paidAmount ?? payment.amount).toLocaleString("en-NG")}`;
  return storage.createNotification({
    userId: payment.tenantId, type: "payment", relatedId: payment.id, isRead: false,
    title: received ? "Rent payment confirmed" : "Rent payment not accepted",
    message: received ? `Your ${amount} rent payment has been confirmed` : `Your ${amount} rent payment was not accepted. Contact your property manager.`,
  });
};

/** A lease can only be given to someone this person can already see, never to another company's tenant. */
async function canLetTo(user: { id: string; role: string }, tenantId: string): Promise<boolean> {
  const [living, without] = await Promise.all([
    user.role === "landlord" ? storage.getTenantsByOwner(user.id) : storage.getTenantsByManager(user.id),
    storage.getTenantsWithoutUnit(user.id, user.role),
  ]);
  return [...living, ...without].some((tenant) => tenant.id === tenantId);
}

/** Runs before multer, so anonymous callers can't make the server buffer files. */
const requireAuth: RequestHandler = (req, res, next) => {
  if (!req.isAuthenticated()) return res.sendStatus(401);
  next();
};

/** Run a multer parser, reporting its errors (too large, too many) as 400s. */
const parseUpload = (parser: RequestHandler): RequestHandler => (req, res, next) => {
  parser(req, res, keepContext((error?: unknown) => {
    if (error) return res.status(400).json({ error: error instanceof Error ? error.message : "Upload failed" });
    next();
  }));
};

/**
 * Tenants and maintenance staff must be verified before using the API. The
 * screens redirect too, but this is the check that counts. Account routes
 * (sign in/out, profile, password) are registered earlier and stay reachable.
 */
const requireVerified: RequestHandler = (req, res, next) => {
  if (!req.isAuthenticated()) return next();
  const { role, kycStatus, id } = req.user;
  if (role !== "tenant" && role !== "maintenance_staff") return next();
  if (kycStatus === "approved") return next();
  if (req.path === "/kyc/submit" || req.path === `/kyc/${id}/document`) return next();
  res.status(403).json({ error: "Your identity must be verified before you can do this" });
};

// ------------------------------------------------------------
// Scope helpers
// ------------------------------------------------------------

/** Verify that the given user has management/ownership access to the property */
async function canAccessProperty(userId: string, role: string, propertyId: string): Promise<boolean> {
  const property = await storage.getProperty(propertyId);
  if (!property) return false;
  if (role === "landlord") return property.ownerId === userId;
  if (role === "property_manager") return manages(userId, property);
  return false;
}

/** Verify that the given unit belongs to a property that the user can access */
async function canAccessUnit(userId: string, role: string, unitId: string): Promise<boolean> {
  const unit = await storage.getUnit(unitId);
  if (!unit) return false;
  return canAccessProperty(userId, role, unit.propertyId);
}

async function canViewProperty(userId: string, role: string, propertyId: string): Promise<boolean> {
  if (role === "landlord" || role === "property_manager") {
    return canAccessProperty(userId, role, propertyId);
  }
  if (role === "tenant") {
    const stats = await storage.getDashboardStats(userId, role);
    return stats?.property?.id === propertyId;
  }
  if (role === "maintenance_staff") {
    const assigned = await storage.getMaintenanceRequestsByAssignee(userId);
    return assigned.some((request) => request.propertyId === propertyId);
  }
  return false;
}

/** Property IDs a landlord/manager can access (owns or manages). */
async function accessiblePropertyIds(userId: string, role: string): Promise<Set<string>> {
  let props: Property[] = [];
  if (role === "landlord") props = await storage.getPropertiesByOwner(userId);
  else if (role === "property_manager") props = await storage.getPropertiesByManager(userId);
  return new Set(props.map((p) => p.id));
}

/** May this manager/landlord review the given tenant's or staff member's identity? */
async function canReviewIdentity(
  reviewer: { id: string; role: string },
  target: { id: string; role: string },
): Promise<boolean> {
  if (reviewer.role !== "property_manager" && reviewer.role !== "landlord") return false;
  if (target.role === "tenant") {
    const scoped =
      reviewer.role === "property_manager"
        ? await storage.getTenantsByManager(reviewer.id)
        : await storage.getTenantsByOwner(reviewer.id);
    const invited = await storage.getTenantsInvitedBy(reviewer.id);
    return [...scoped, ...invited].some((t) => t.id === target.id);
  }
  if (target.role === "maintenance_staff") {
    const propertyIds = Array.from(await accessiblePropertyIds(reviewer.id, reviewer.role));
    return storage.isStaffAssignedToAnyProperty(propertyIds, target.id);
  }
  return false;
}

/**
 * FIX (7): Enforce a relationship between message sender and receiver.
 *  - tenant → manager/owner of their current property
 *  - manager/owner → tenants in accessible units, their property counterpart
 *    (owner<->manager on an accessible property), or maintenance staff assigned
 *    to a work order on an accessible property
 *  - maintenance staff → tenant / manager / owner tied to a work order assigned
 *    to them
 * Returns false for unrelated / cross-portfolio recipients.
 */
async function canMessageRecipient(
  sender: { id: string; role: string },
  receiver: { id: string; role: string },
): Promise<boolean> {
  if (sender.id === receiver.id) return false;
  if (sender.role === "portfolio_staff" || receiver.role === "portfolio_staff") return canMessageStaff(sender, receiver);

  if (sender.role === "tenant") {
    if (receiver.role !== "property_manager" && receiver.role !== "landlord") return false;
    const stats = await storage.getDashboardStats(sender.id, "tenant");
    const property = stats?.property;
    if (!property) return false;
    if (receiver.role === "landlord") return property.ownerId === receiver.id;
    return property.managerId === receiver.id;
  }

  if (sender.role === "property_manager" || sender.role === "landlord") {
    const propIds = await accessiblePropertyIds(sender.id, sender.role);
    if (propIds.size === 0) return false;

    if (receiver.role === "tenant") {
      // Tenant must occupy a unit in an accessible property.
      const stats = await storage.getDashboardStats(receiver.id, "tenant");
      return !!stats?.property && propIds.has(stats.property.id);
    }
    if (receiver.role === "property_manager" || receiver.role === "landlord") {
      // Counterpart on an accessible property (the other side of owner/manager).
      for (const pid of Array.from(propIds)) {
        const property = await storage.getProperty(pid);
        if (!property) continue;
        if (property.ownerId === receiver.id || property.managerId === receiver.id) return true;
      }
      return false;
    }
    if (receiver.role === "maintenance_staff") {
      // Staff assigned to a work order on an accessible property.
      const assigned = await storage.getMaintenanceRequestsByAssignee(receiver.id);
      return assigned.some((r) => propIds.has(r.propertyId));
    }
    return false;
  }

  if (sender.role === "maintenance_staff") {
    // Only counterparts tied to a work order assigned to this staff member.
    const assigned = await storage.getMaintenanceRequestsByAssignee(sender.id);
    if (assigned.length === 0) return false;
    const propertyIds = new Set(assigned.map((r) => r.propertyId));

    if (receiver.role === "tenant") {
      const stats = await storage.getDashboardStats(receiver.id, "tenant");
      return !!stats?.property && propertyIds.has(stats.property.id);
    }
    if (receiver.role === "property_manager" || receiver.role === "landlord") {
      for (const pid of Array.from(propertyIds)) {
        const property = await storage.getProperty(pid);
        if (!property) continue;
        if (receiver.role === "landlord" && property.ownerId === receiver.id) return true;
        if (receiver.role === "property_manager" && property.managerId === receiver.id) return true;
      }
      return false;
    }
    return false;
  }

  return false;
}

/** Leaves out the figures a staff member's reports are set to hide. */
function summaryFor(summary: FinancialSummary) {
  const income = sees("income"), rent = sees("rent"), occupancy = sees("occupancy");
  const hidden = {
    ...(income ? {} : { collectedRent: null, operatingExpenses: null, maintenanceCosts: null, netOperatingIncome: null }),
    ...(rent ? {} : { expectedRent: null, outstandingBalance: null }),
  };
  const visible = { payment: rent || income, expense: income, maintenance: may("maintenance") || sees("maintenance"), lease: true };
  return {
    ...summary, totals: { ...summary.totals, ...hidden }, previousTotals: { ...summary.previousTotals, ...hidden },
    occupancy: occupancy ? summary.occupancy : null,
    properties: summary.properties.map((row) => ({ ...row, ...hidden, ...(occupancy ? {} : { totalUnits: null, occupiedUnits: null }) })),
    recentActivity: summary.recentActivity.filter((item) => visible[item.type] && (sees("fees") || !item.title.startsWith("management fee")))
      .map((item) => (item.type === "maintenance" && !income ? { ...item, amount: undefined } : item)),
  };
}

const RENTAL_TYPE_FOR: Record<Property["propertyType"], Unit["rentalType"]> = {
  tenancy_house: "tenancy",
  shortlet_apartment: "shortlet",
  hotel: "hotel",
};

const NOT_FOR_TENANCY = "This unit is set up for shortlets or hotel stays. Change its rental type before adding a lease.";

export async function registerRoutes(app: Express): Promise<Server> {
  setupAuth(app);

  // Property and repair photos. Signed-in users only; <img> tags send the
  // session cookie. The headers stop any older non-image file from running.
  app.use(
    "/uploads",
    requireAuth,
    async (req, res, next) => {
      try {
        // Identity documents uploaded before private storage existed are only
        // available through /api/kyc/:userId/document.
        if (await storage.isLegacyKycPath(`/uploads${req.path}`)) return res.sendStatus(404);
        next();
      } catch (error) {
        next(error);
      }
    },
    express.static(uploadsDir, {
      index: false,
      setHeaders: (res) => {
        res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
        res.setHeader("Cache-Control", "private, max-age=3600");
      },
    }),
    (_req, res) => {
      res.sendStatus(404);
    },
  );

  app.use("/api", requireVerified);
  app.use("/api", teamGate);

  // ------------------------------------------------------------
  // PROPERTIES
  // ------------------------------------------------------------
  app.get("/api/properties", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);

      let props: Property[];
      if (req.user.role === "property_manager") {
        props = await storage.getPropertiesByManager(req.user.id);
      } else if (req.user.role === "landlord") {
        props = await storage.getPropertiesByOwner(req.user.id);
      } else if (req.user.role === "tenant") {
        const stats = await storage.getDashboardStats(req.user.id, req.user.role);
        props = stats?.property ? [stats.property] : [];
      } else if (req.user.role === "maintenance_staff") {
        const assigned = await storage.getMaintenanceRequestsByAssignee(req.user.id);
        const propertyIds = Array.from(new Set(assigned.map((request) => request.propertyId)));
        props = (await Promise.all(propertyIds.map((id) => storage.getProperty(id))))
          .filter((property): property is Property => property !== undefined);
      } else {
        props = [];
      }

      res.json(props);
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/properties/:id", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);

      const property = await storage.getProperty(req.params.id);
      if (!property) return res.sendStatus(404);

      if (!(await canViewProperty(req.user.id, req.user.role, property.id))) return res.sendStatus(403);

      res.json(property);
    } catch (error) {
      next(error);
    }
  });

  // FIX (4): POST uses insertPropertySchema (not partial update schema)
  app.post("/api/properties", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      if (req.user.role !== "property_manager" && req.user.role !== "landlord") {
        return res.sendStatus(403);
      }

      let ownerId = req.user.id;
      let ownerTemporaryPassword: string | undefined;
      let invitedOwner: { name: string; email: string } | undefined;
      if (req.user.role === "property_manager") {
        const ownerEmail = z.string().trim().email().safeParse(req.body.ownerEmail);
        if (!ownerEmail.success) {
          return res.status(400).json({
            error: "The property owner's email is required",
          });
        }

        const existingOwner = await storage.getUserByEmail(ownerEmail.data);
        if (existingOwner) {
          if (existingOwner.role !== "landlord") {
            return res.status(400).json({
              error: "That email belongs to an account that isn't a property owner",
            });
          }
          ownerId = existingOwner.id;
        } else {
          const ownerName = z.string().trim().min(1).safeParse(req.body.ownerName);
          if (!ownerName.success) {
            return res.status(400).json({
              error: "The property owner's name is required to invite a new owner account",
            });
          }
          const invited = await createInvitedAccount("landlord", ownerName.data, ownerEmail.data, req.user.id);
          ownerId = invited.user.id;
          ownerTemporaryPassword = invited.temporaryPassword;
          invitedOwner = { name: ownerName.data, email: ownerEmail.data };
        }
      }

      const parsed = insertPropertySchema.safeParse({
        ...req.body,
        ownerId,
        managerId: req.user.role === "property_manager" ? req.user.id : req.body.managerId,
      });

      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues });
      }
      const owner = await storage.getUser(parsed.data.ownerId);
      if (!owner || owner.role !== "landlord") {
        return res.status(400).json({ error: "ownerId must identify a property owner" });
      }
      if (parsed.data.managerId) {
        const manager = await storage.getUser(parsed.data.managerId);
        if (!manager || manager.role !== "property_manager") {
          return res.status(400).json({ error: "managerId must identify a property manager" });
        }
      }

      const property = await storage.createProperty(parsed.data);

      let ownerInviteEmailSent = false;
      if (invitedOwner && ownerTemporaryPassword) {
        const result = await sendInviteEmail({
          to: invitedOwner.email,
          name: invitedOwner.name,
          role: "landlord",
          temporaryPassword: ownerTemporaryPassword,
          invitedByName: req.user.name,
          propertyName: property.name,
        });
        ownerInviteEmailSent = result.sent;
      }

      res.status(201).json({ ...property, ownerTemporaryPassword, ownerInviteEmailSent });
    } catch (error) {
      next(error);
    }
  });

  app.patch("/api/properties/:id", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      if (req.user.role !== "property_manager" && req.user.role !== "landlord") {
        return res.sendStatus(403);
      }

      const property = await storage.getProperty(req.params.id);
      if (!property) return res.sendStatus(404);

      if (req.user.role === "landlord" && property.ownerId !== req.user.id) return res.sendStatus(403);
      if (req.user.role === "property_manager" && !manages(req.user.id, property)) return res.sendStatus(403);

      const parsed = updatePropertySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues });
      }

      // Prevent managers from changing ownerId
      const updates: any = { ...parsed.data };
      if (req.user.role === "property_manager") delete updates.ownerId;
      if (updates.ownerId) {
        const owner = await storage.getUser(updates.ownerId);
        if (!owner || owner.role !== "landlord") {
          return res.status(400).json({ error: "ownerId must identify a property owner" });
        }
      }
      if (updates.managerId) {
        const manager = await storage.getUser(updates.managerId);
        if (!manager || manager.role !== "property_manager") {
          return res.status(400).json({ error: "managerId must identify a property manager" });
        }
      }

      const updated = await storage.updateProperty(req.params.id, updates);
      res.json(updated);
    } catch (error) {
      next(error);
    }
  });

  // ------------------------------------------------------------
  // UNITS  — FIX (5): scope GET/POST/PATCH to property ownership
  // ------------------------------------------------------------
  app.get("/api/properties/:propertyId/units", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);

      const propertyId = req.params.propertyId;
      // Tenants can only see units for their own property
      if (req.user.role === "tenant") {
        const unit = await db_getUnitForTenant(req.user.id);
        if (!unit || unit.propertyId !== propertyId) return res.sendStatus(403);
        return res.json([unit]);
      } else if (req.user.role === "landlord" || req.user.role === "property_manager") {
        const ok = await canAccessProperty(req.user.id, req.user.role, propertyId);
        if (!ok) return res.sendStatus(403);
      } else if (req.user.role === "maintenance_staff") {
        if (!(await canViewProperty(req.user.id, req.user.role, propertyId))) return res.sendStatus(403);
      } else {
        return res.sendStatus(403);
      }

      const unitList = await storage.getUnitsByProperty(propertyId);
      res.json(unitList);
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/properties/:propertyId/units", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      if (req.user.role !== "property_manager" && req.user.role !== "landlord") {
        return res.sendStatus(403);
      }

      const ok = await canAccessProperty(req.user.id, req.user.role, req.params.propertyId);
      if (!ok) return res.sendStatus(403);

      const parsed = insertUnitSchema.safeParse({
        ...req.body,
        propertyId: req.params.propertyId,
        rentalType: req.body.rentalType ?? RENTAL_TYPE_FOR[(await storage.getProperty(req.params.propertyId))!.propertyType],
        status: "vacant",
        currentTenantId: null,
        leaseStart: null,
        leaseEnd: null,
      });

      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues });
      }

      const unit = await storage.createUnit(parsed.data);
      res.status(201).json(unit);
    } catch (error) {
      next(error);
    }
  });

  app.patch("/api/units/:id", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      if (req.user.role !== "property_manager" && req.user.role !== "landlord") {
        return res.sendStatus(403);
      }

      // FIX (5): verify the unit belongs to user's property
      const ok = await canAccessUnit(req.user.id, req.user.role, req.params.id);
      if (!ok) return res.sendStatus(403);

      const leaseOwnedFields = ["status", "currentTenantId", "leaseStart", "leaseEnd"];
      if (
        req.body &&
        typeof req.body === "object" &&
        leaseOwnedFields.some((field) => Object.prototype.hasOwnProperty.call(req.body, field))
      ) {
        return res.status(400).json({
          error: "Unit occupancy can only be changed through lease transitions",
        });
      }

      const parsed = insertUnitSchema.partial().omit({ propertyId: true }).safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.issues });

      const unitUpdates: any = { ...parsed.data };

      if (Object.keys(unitUpdates).length === 0) {
        return res.status(400).json({
          error: "Unit occupancy can only be changed through lease transitions",
        });
      }

      if (unitUpdates.rentalType && unitUpdates.rentalType !== "tenancy") {
        const current = await storage.getUnit(req.params.id);
        if (current?.currentTenantId || (await storage.getBlockingLeasesForUnit(req.params.id)).length) {
          return res.status(409).json({ error: "End the current lease before changing how this unit is let" });
        }
      }
      if (unitUpdates.rentalType && unitUpdates.rentalType !== "shortlet" && await hasOpenBookings(req.params.id)) {
        return res.status(409).json({ error: "Finish or cancel this unit's shortlet bookings before changing how it is let" });
      }

      const unit = await storage.updateUnit(req.params.id, unitUpdates);
      res.json(unit);
    } catch (error) {
      next(error);
    }
  });

  // ------------------------------------------------------------
  // LEASES
  // ------------------------------------------------------------
  app.get("/api/leases", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);

      let leaseList;
      if (req.user.role === "tenant") {
        leaseList = await storage.getLeasesByTenant(req.user.id);
      } else if (req.user.role === "landlord") {
        leaseList = await storage.getLeasesByOwner(req.user.id);
      } else if (req.user.role === "property_manager") {
        leaseList = await storage.getLeasesByManager(req.user.id);
      } else {
        return res.sendStatus(403);
      }

      res.json(leaseList);
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/leases/:id", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);

      const lease = await storage.getLease(req.params.id);
      if (!lease) return res.sendStatus(404);

      if (req.user.role === "tenant" && lease.tenantId !== req.user.id) return res.sendStatus(403);
      if (req.user.role === "landlord" || req.user.role === "property_manager") {
        const ok = await canAccessProperty(req.user.id, req.user.role, lease.propertyId);
        if (!ok) return res.sendStatus(403);
      } else if (req.user.role !== "tenant") {
        return res.sendStatus(403);
      }

      res.json(lease);
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/leases", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      if (req.user.role !== "property_manager" && req.user.role !== "landlord") {
        return res.sendStatus(403);
      }

      const parsed = insertLeaseSchema.safeParse({
        ...req.body,
        createdBy: req.user.id,
      });

      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues });
      }

      const ok = await canAccessProperty(req.user.id, req.user.role, parsed.data.propertyId);
      if (!ok) return res.sendStatus(403);
      const unit = await storage.getUnit(parsed.data.unitId);
      if (!unit || unit.propertyId !== parsed.data.propertyId) {
        return res.status(400).json({ error: "Unit does not belong to the selected property" });
      }
      if (unit.rentalType !== "tenancy") return res.status(409).json({ error: NOT_FOR_TENANCY });
      const tenant = await storage.getUser(parsed.data.tenantId);
      if (!tenant || tenant.role !== "tenant" || !(await canLetTo(req.user, tenant.id))) {
        return res.status(400).json({ error: "tenantId must identify a tenant" });
      }

      // FIX (4): validate lease date range.
      if (parsed.data.endDate && parsed.data.endDate.getTime() < parsed.data.startDate.getTime()) {
        return res.status(400).json({ error: "endDate must be on or after startDate" });
      }
      const { instalments, ...rent } = finance.rentTerms(req.body, parsed.data);

      // FIX (4): prevent more than one active/notice lease per unit.
      const status = parsed.data.status ?? "draft";
      if (status === "active" || status === "notice_given") {
        const blocking = await storage.getBlockingLeasesForUnit(parsed.data.unitId);
        if (blocking.length > 0) {
          return res.status(409).json({ error: "Unit already has an active or notice-period lease" });
        }
      }

      // FIX (5): direct activation OR notice_given on create synchronizes the
      // unit assignment atomically (both keep the unit occupied).
      if (status === "active" || status === "notice_given") {
        const leaseInput = {
          ...parsed.data,
          ...rent,
          status: "draft" as const, // create as draft, then transition atomically
          signedAt: parsed.data.signedAt ?? new Date(),
          noticeGivenAt:
            status === "notice_given"
              ? parsed.data.noticeGivenAt ?? new Date()
              : parsed.data.noticeGivenAt ?? null,
        };
        const syncUpdates: any = { signedAt: parsed.data.signedAt ?? new Date() };
        if (status === "notice_given") {
          syncUpdates.noticeGivenAt = parsed.data.noticeGivenAt ?? new Date();
        }
        const activated = await storage.createAndActivateLease(leaseInput, syncUpdates, status, instalments);
        await finance.fixLeaseTerms(activated.id);
        const place = await storage.getProperty(activated.propertyId);
        await storage.createNotification({
          userId: activated.tenantId, type: "lease", relatedId: activated.id, isRead: false,
          title: "You have a new lease", message: `Unit ${unit.unitNumber}, ${place?.name}. Open Lease to see the dates and rent.`,
        });
        return res.status(201).json(activated);
      }

      const lease = await storage.createLease({ ...parsed.data, ...rent }, instalments);
      res.status(201).json(lease);
    } catch (error) {
      if (error instanceof finance.FinanceError) return res.status(error.status).json({ error: error.message });
      if (
        error instanceof Error &&
        /Unit (already has an active or notice-period lease|is occupied by another tenant or unavailable)/i.test(
          error.message,
        )
      ) {
        return res.status(409).json({ error: error.message });
      }
      next(error);
    }
  });

  app.patch("/api/leases/:id", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      if (req.user.role !== "property_manager" && req.user.role !== "landlord") {
        return res.sendStatus(403);
      }

      const lease = await storage.getLease(req.params.id);
      if (!lease) return res.sendStatus(404);

      const ok = await canAccessProperty(req.user.id, req.user.role, lease.propertyId);
      if (!ok) return res.sendStatus(403);

      const parsed = updateLeaseSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues });
      }

      const updates: any = { ...parsed.data };
      delete updates.propertyId;
      delete updates.unitId;
      delete updates.tenantId;
      delete updates.createdBy;
      delete updates.renewalOfLeaseId;

      // FIX (4): validate the resulting date range.
      const effStart = updates.startDate ?? lease.startDate;
      const effEnd = updates.endDate !== undefined ? updates.endDate : lease.endDate;
      if (effStart && effEnd && effEnd.getTime() < effStart.getTime()) {
        return res.status(400).json({ error: "endDate must be on or after startDate" });
      }

      const day = (value: Date | null | undefined) => (value ? lagosDate(value) : null);
      const termsChange =
        day(effStart) !== day(lease.startDate) ||
        day(effEnd) !== day(lease.endDate) ||
        (updates.rentAmount !== undefined && toKobo(updates.rentAmount) !== toKobo(lease.rentAmount));
      if (termsChange && (await finance.getInstalments([lease.id])).length) {
        return res.status(409).json({
          error: "This lease has a rent schedule, so its rent and dates are fixed. Renew it for a new term, or end it and add a new lease.",
        });
      }

      const newStatus = updates.status;
      if (newStatus !== undefined || termsChange) await requireNoRenewal(lease.id);

      // FIX (4): prevent multiple active/notice leases per unit on transition.
      if (
        (newStatus === "active" || newStatus === "notice_given") &&
        newStatus !== lease.status
      ) {
        const blocking = await storage.getBlockingLeasesForUnit(lease.unitId, lease.id);
        if (blocking.length > 0) {
          return res.status(409).json({ error: "Unit already has an active or notice-period lease" });
        }
      }

      if (newStatus === "notice_given" && !lease.noticeGivenAt) updates.noticeGivenAt = new Date();
      if (newStatus === "terminated" && !lease.terminatedAt) updates.terminatedAt = new Date();
      if (newStatus === "active" && !lease.signedAt) updates.signedAt = new Date();

      // FIX (4)+(5): activation and notice_given transitions synchronize the unit
      // assignment atomically (including draft->notice_given); terminal
      // transitions release the unit atomically.
      if (
        (newStatus === "active" || newStatus === "notice_given") &&
        newStatus !== lease.status
      ) {
        const activated = await storage.activateLease(req.params.id, updates, newStatus);
        await finance.fixLeaseTerms(activated.id);
        return res.json(activated);
      }
      if ((newStatus === "terminated" || newStatus === "expired") && newStatus !== lease.status) {
        const transitioned = await storage.transitionLease(req.params.id, updates);
        return res.json(transitioned);
      }

      const updated = await storage.updateLease(req.params.id, updates);
      res.json(updated);
    } catch (error) {
      if (error instanceof finance.FinanceError) return res.status(error.status).json({ error: error.message });
      if (
        error instanceof Error &&
        /Unit (already has an active or notice-period lease|is occupied by another tenant or unavailable)/i.test(
          error.message,
        )
      ) {
        return res.status(409).json({ error: error.message });
      }
      next(error);
    }
  });

  // ------------------------------------------------------------
  // EXPENSES
  // ------------------------------------------------------------
  app.get("/api/expenses", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      if (req.user.role === "tenant" || req.user.role === "maintenance_staff") return res.sendStatus(403);

      let expenseList;
      if (req.user.role === "landlord") {
        expenseList = await storage.getExpensesByOwner(req.user.id);
      } else if (req.user.role === "property_manager") {
        expenseList = await storage.getExpensesByManager(req.user.id);
      } else {
        expenseList = await storage.getExpenses();
      }

      // The company's own fee is its business, even when it was entered by hand.
      res.json(sees("fees") ? expenseList : expenseList.filter((expense) => expense.category !== "management_fee"));
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/expenses", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      if (req.user.role !== "property_manager" && req.user.role !== "landlord") return res.sendStatus(403);

      const parsed = insertExpenseSchema.safeParse(req.body);

      if (!parsed.success) return res.status(400).json({ error: parsed.error.issues });

      // FIX (4): never trust client-supplied audit/ownership fields. Force
      // createdBy to the acting user, force isDemo=false for the live UI, and
      // drop any client-supplied approvedBy/paidBy.
      const expenseData: any = { ...parsed.data };

      const ok = await canAccessProperty(req.user.id, req.user.role, expenseData.propertyId);
      if (!ok) return res.sendStatus(403);
      if (expenseData.unitId) {
        const unit = await storage.getUnit(expenseData.unitId);
        if (!unit || unit.propertyId !== expenseData.propertyId) {
          return res.status(400).json({ error: "Unit does not belong to the selected property" });
        }
      }
      if (expenseData.maintenanceRequestId) {
        const request = await storage.getMaintenanceRequest(expenseData.maintenanceRequestId);
        if (!request || request.propertyId !== expenseData.propertyId) {
          return res.status(400).json({ error: "Work order does not belong to the selected property" });
        }
        // FIX (2): a maintenance-linked expense is always categorized as maintenance
        // so it is counted canonically as maintenance cost.
        expenseData.category = "maintenance";
      }

      const property = (await storage.getProperty(expenseData.propertyId))!;
      if (expenseData.paidFrom === "manager" && !property.managerId) {
        return res.status(400).json({ error: "This property has no manager to have paid it" });
      }
      if (expenseData.category === "management_fee" && (await finance.listAgreements(req.user)).some(
        (agreement) => agreement.inForce && agreement.landlordId === property.ownerId && agreement.managerId === property.managerId,
      )) {
        return res.status(400).json({ error: "Management fees are charged automatically under your agreement" });
      }

      // createExpense decides approval from the role, never from the request.
      const expense = await finance.createExpense(expenseData, req.user);
      if (expense.status === "pending") {
        await storage.createNotification({
          userId: property.ownerId,
          type: "finance",
          title: "Expense needs your approval",
          message: `${expense.description}, ₦${Number(expense.amount).toLocaleString("en-NG")} for ${property.name}`,
          relatedId: expense.id,
          isRead: false,
        });
      } else if (expense.status === "checking") {
        await askForCheck(req.user.id, property.id, expense.amount, "Expense", `${expense.description}, ₦${Number(expense.amount).toLocaleString("en-NG")} for ${property.name}`, expense.id);
      }
      res.status(201).json(expense);
    } catch (error) {
      next(error);
    }
  });

  app.patch("/api/expenses/:id", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      if (req.user.role !== "property_manager" && req.user.role !== "landlord") return res.sendStatus(403);

      const expense = await storage.getExpense(req.params.id);
      if (!expense) return res.sendStatus(404);

      const ok = await canAccessProperty(req.user.id, req.user.role, expense.propertyId);
      if (!ok) return res.sendStatus(403);
      if (req.user.role === "landlord" && hiddenFromLandlord(expense)) return res.sendStatus(404);

      const parsed = updateExpenseSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.issues });

      const expenseUpdates: any = { ...parsed.data };
      // FIX (4): these fields are immutable via PATCH — never trust the client.
      delete expenseUpdates.propertyId;
      delete expenseUpdates.createdBy;
      delete expenseUpdates.isDemo;
      delete expenseUpdates.approvedBy;
      delete expenseUpdates.paidBy;

      // FIX (4): if unitId or maintenanceRequestId changes, it must belong to the
      // expense's existing property (property itself is immutable here).
      if (expenseUpdates.unitId) {
        const unit = await storage.getUnit(expenseUpdates.unitId);
        if (!unit || unit.propertyId !== expense.propertyId) {
          return res.status(400).json({ error: "Unit does not belong to the expense property" });
        }
      }
      if (expenseUpdates.maintenanceRequestId) {
        const request = await storage.getMaintenanceRequest(expenseUpdates.maintenanceRequestId);
        if (!request || request.propertyId !== expense.propertyId) {
          return res.status(400).json({ error: "Work order does not belong to the expense property" });
        }
      }

      // FIX (2): a maintenance-linked expense is always categorized as maintenance.
      const effectiveMrId =
        expenseUpdates.maintenanceRequestId !== undefined
          ? expenseUpdates.maintenanceRequestId
          : expense.maintenanceRequestId;
      if (effectiveMrId) expenseUpdates.category = "maintenance";

      const updated = await finance.updatePendingExpense(req.params.id, expenseUpdates);
      res.json(updated);
    } catch (error) {
      if (error instanceof finance.FinanceError) return res.status(error.status).json({ error: error.message });
      next(error);
    }
  });

  // ------------------------------------------------------------
  // MAINTENANCE REQUESTS
  // ------------------------------------------------------------
  app.get("/api/maintenance", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);

      let requests;
      if (req.user.role === "tenant") {
        requests = await storage.getMaintenanceRequestsByTenant(req.user.id);
      } else if (req.user.role === "maintenance_staff") {
        // FIX (5): staff sees only requests assigned to them
        requests = await storage.getMaintenanceRequestsByAssignee(req.user.id);
      } else if (req.user.role === "property_manager") {
        requests = await storage.getMaintenanceRequestsByManager(req.user.id);
      } else if (req.user.role === "landlord") {
        requests = await storage.getMaintenanceRequestsByOwner(req.user.id);
      } else {
        requests = await storage.getMaintenanceRequests();
      }

      res.json(req.user.role === "property_manager" ? requests : requests.map(finance.hideUnchecked));
    } catch (error) {
      next(error);
    }
  });

  // FIX (3): preserve req.body.photos for JSON submissions; only override when multipart files uploaded
  app.post("/api/maintenance", requireAuth, parseUpload(upload.array("photos", 5)), async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      if (req.user.role === "maintenance_staff") return res.sendStatus(403);

      // Use uploaded file names if any files were provided via multipart,
      // otherwise preserve req.body.photos (JSON array) or default to []
      let photos: any;
      let uploadedPhotos: Array<{ buffer: Buffer; type: NonNullable<ReturnType<typeof detectImage>> }> = [];
      if (req.files && (req.files as Express.Multer.File[]).length > 0) {
        const files = req.files as Express.Multer.File[];
        const types = files.map((f) => detectImage(f.buffer));
        if (types.some((type) => !type)) return res.status(400).json({ error: NOT_AN_IMAGE });
        uploadedPhotos = files.map((f, i) => ({ buffer: f.buffer, type: types[i]! }));
        photos = [];
      } else if (req.body.photos !== undefined) {
        // Could be a JSON array string or already an array. Parse safely.
        if (typeof req.body.photos === "string") {
          try {
            photos = JSON.parse(req.body.photos);
          } catch {
            return res.status(400).json({ error: "photos must be a valid JSON array" });
          }
        } else {
          photos = req.body.photos;
        }
      } else {
        photos = [];
      }

      const unitId = req.body.unitId;
      const propertyId = req.body.propertyId;
      if (!unitId || !propertyId) {
        return res.status(400).json({ error: "unitId and propertyId are required" });
      }

      // A work order's location is a server-enforced invariant for every role:
      // the selected unit must exist and belong to the stated property.
      const unit = await storage.getUnit(unitId);
      if (!unit || unit.propertyId !== propertyId) {
        return res.status(400).json({ error: "Unit does not belong to the selected property" });
      }

      if (req.user.role === "tenant") {
        if (unit.currentTenantId !== req.user.id) {
          return res.status(403).json({ error: "Unit does not belong to your tenancy" });
        }
      } else if (!(await canAccessProperty(req.user.id, req.user.role, propertyId))) {
        return res.sendStatus(403);
      }

      const parsed = insertMaintenanceRequestSchema.safeParse({
        ...req.body,
        photos,
        requestedBy: req.user.id,
        // New requests always enter through the safe initial lifecycle state.
        // Assignment and scheduling are controlled by PATCH after roster checks;
        // progress, completion, costs, notes, and timestamps are staff/server owned.
        status: "open",
        assignedTo: null,
        scheduledDate: null,
        scheduledEndDate: null,
        actualCost: null,
        estimatedCost: null,
        completionNotes: null,
      });

      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues });
      }

      // Stored only once the request is known to be valid and permitted.
      if (uploadedPhotos.length > 0) {
        const stored = await Promise.all(uploadedPhotos.map((p) => storePhoto(p.buffer, p.type)));
        parsed.data.photos = stored.map((p) => p.path);
      }

      const request = await storage.createMaintenanceRequest(parsed.data);

      const property = await storage.getProperty(parsed.data.propertyId);
      if (property) {
        const notifyTargets = new Set<string>();
        if (property.managerId) notifyTargets.add(property.managerId);
        if (property.ownerId && property.ownerId !== property.managerId) notifyTargets.add(property.ownerId);
        notifyTargets.delete(req.user.id);

        for (const targetId of Array.from(notifyTargets)) {
          await storage.createNotification({
            userId: targetId,
            type: "maintenance_request",
            title: "New Maintenance Request",
            message: `New ${parsed.data.priority} priority request: ${parsed.data.title}`,
            relatedId: request.id,
            isRead: false,
          }, { propertyId: property.id });
        }
      }

      res.status(201).json(request);
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.issues });
      next(error);
    }
  });

  // FIX (5): PATCH /api/maintenance/:id — assignee scope for staff, property scope for manager/landlord
  app.patch("/api/maintenance/:id", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);

      const existing = await storage.getMaintenanceRequest(req.params.id);
      if (!existing) return res.sendStatus(404);

      const role = req.user.role;

      if (role === "tenant") return res.sendStatus(403);

      // FIX (5): maintenance_staff can only update requests assigned to them
      if (role === "maintenance_staff" && existing.assignedTo !== req.user.id) {
        return res.sendStatus(403);
      }

      // Scope check for manager/landlord
      if (role === "property_manager" || role === "landlord") {
        const ok = await canAccessProperty(req.user.id, role, existing.propertyId);
        if (!ok) return res.sendStatus(403);
      }

      const parsed = updateMaintenanceRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues });
      }

      const updates: any = { ...parsed.data, updatedBy: req.user.id };

      // FIX (C): assignee is immutable once work has begun. A no-op (assigning
      // the same staff already on the request) is permitted; changing or clearing
      // it once in_progress/completed/closed is rejected.
      if (updates.assignedTo !== undefined) {
        const changingAssignee = (updates.assignedTo ?? null) !== (existing.assignedTo ?? null);
        if (changingAssignee && !(existing.status === "open" || existing.status === "scheduled")) {
          return res.status(409).json({
            error: "Assignee cannot be changed once work is in progress, completed, or closed",
          });
        }
      }

      if (updates.assignedTo) {
        const assignee = await storage.getUser(updates.assignedTo);
        if (!assignee || assignee.role !== "maintenance_staff") {
          return res.status(400).json({ error: "assignedTo must identify maintenance staff" });
        }
        // FIX (B): the assignee must be associated with this work order's property.
        const associated = await storage.isStaffAssignedToProperty(existing.propertyId, updates.assignedTo);
        if (!associated) {
          return res.status(400).json({
            error: "assignedTo is not part of this property's maintenance roster",
          });
        }
      }

      // FIX (5): timestamps are server-owned; never trust client-supplied ones.
      delete updates.startedAt;
      delete updates.completedAt;
      delete updates.closedAt;
      delete (updates as any).assignedAt;

      if (updates.assignedTo && updates.assignedTo !== existing.assignedTo) {
        (updates as any).assignedAt = new Date();
      }

      const targetStatus: string | undefined = updates.status;

      if (role === "maintenance_staff") {
        // FIX (5): staff can only touch a request they are assigned to, and only
        // via the open/scheduled -> in_progress -> completed pipeline.
        const staffAllowed = new Set(["status", "completionNotes", "actualCost", "updatedBy"]);
        for (const key of Object.keys(updates)) {
          if (!staffAllowed.has(key)) delete updates[key];
        }
        // Staff cannot start work on an unassigned request.
        if (!existing.assignedTo) {
          return res.status(409).json({ error: "Request must be assigned before work can begin" });
        }
        if (targetStatus !== undefined) {
          const from = existing.status;
          const valid =
            (targetStatus === "in_progress" && (from === "open" || from === "scheduled")) ||
            (targetStatus === "completed" && from === "in_progress");
          if (!valid) {
            return res.status(409).json({ error: `Invalid status transition from ${from} to ${targetStatus}` });
          }
        }
      } else {
        delete updates.actualCost;
        delete updates.completionNotes;

        // FIX (6): managers/owners assign & schedule, and may close only a
        // completed request. They do NOT perform the in_progress/completed work
        // steps, and may never reopen a request. Allowed status targets:
        //   - same-status (no-op) is always allowed
        //   - open      : only if already open (open may only remain open)
        //   - scheduled : only from open or scheduled
        //   - closed    : only from completed
        //   - in_progress / completed : never (staff-only)
        //   - any other/unknown target : rejected
        if (targetStatus !== undefined && targetStatus !== existing.status) {
          const from = existing.status;
          if (targetStatus === "in_progress") {
            return res.status(409).json({ error: "Only assigned staff can start work" });
          }
          if (targetStatus === "completed") {
            return res.status(409).json({ error: "Only assigned staff can complete work" });
          }
          if (targetStatus === "open") {
            return res.status(409).json({ error: "A maintenance request cannot be reopened" });
          }
          if (targetStatus === "scheduled") {
            if (from !== "open" && from !== "scheduled") {
              return res.status(409).json({ error: `Invalid status transition from ${from} to scheduled` });
            }
          } else if (targetStatus === "closed") {
            if (from !== "completed") {
              return res.status(409).json({ error: "Only a completed request can be closed" });
            }
          } else {
            return res.status(409).json({ error: `Invalid status transition to ${targetStatus}` });
          }
        }
        // Scheduling a request requires it to be assigned.
        if (targetStatus === "scheduled" && !existing.assignedTo && !updates.assignedTo) {
          return res.status(409).json({ error: "Request must be assigned before scheduling" });
        }
      }

      // Repairs are paid for by the landlord, so the cost is agreed before work starts.
      const estimate = updates.estimatedCost !== undefined ? updates.estimatedCost : existing.estimatedCost;
      const estimateChanged = updates.estimatedCost !== undefined && toKobo(estimate ?? "0") !== toKobo(existing.estimatedCost ?? "0");
      if (estimateChanged && role === "landlord") {
        Object.assign(updates, { approvedCost: estimate, costApprovedBy: req.user.id, costApprovedAt: new Date(), costChecking: false });
      }
      // A staff estimate the landlord must approve is checked by the company first.
      if (estimateChanged && role === "property_manager") {
        const costChecking = !withinLimit(estimate ?? "0") && finance.repairNeedsApproval({ estimatedCost: estimate ?? null, approvedCost: existing.approvedCost });
        Object.assign(updates, { costChecking, costEnteredBy: staffId() });
      }
      if (targetStatus === "in_progress" && finance.repairNeedsApproval(existing)) {
        return res.status(409).json({ error: "The landlord hasn't approved the cost of this repair yet" });
      }

      // Server-owned timestamp transitions (only on an actual status change).
      const statusChanged = targetStatus !== undefined && targetStatus !== existing.status;
      if (statusChanged && targetStatus === "in_progress" && !existing.startedAt) {
        updates.startedAt = new Date();
      }
      if (statusChanged && targetStatus === "completed") {
        if (!updates.completionNotes?.trim()) {
          return res.status(400).json({ error: "Completion notes are required" });
        }
        updates.completedAt = new Date();
      }
      if (statusChanged && targetStatus === "closed" && !existing.closedAt) {
        updates.closedAt = new Date();
      }

      const updated = await storage.updateMaintenanceRequest(req.params.id, updates);

      // Notifications
      const property = await storage.getProperty(existing.propertyId);
      if (property && updated.costChecking && estimateChanged) {
        await askForCheck(property.managerId!, property.id, updated.estimatedCost!, "Repair estimate", `${existing.title}: ₦${Number(updated.estimatedCost).toLocaleString("en-NG")} at ${property.name}`, existing.id);
      } else if (estimateChanged && role === "property_manager" && property && finance.repairNeedsApproval(updated)) {
        await storage.createNotification({
          userId: property.ownerId,
          type: "finance",
          title: "Repair cost needs your approval",
          message: `${existing.title}: ₦${Number(updated.estimatedCost).toLocaleString("en-NG")} at ${property.name}`,
          relatedId: existing.id,
          isRead: false,
        });
      }
      const notifyTargets = new Set<string>();

      if (updates.status && updates.status !== existing.status) {
        if (existing.requestedBy !== req.user.id) notifyTargets.add(existing.requestedBy);
        if (existing.assignedTo && existing.assignedTo !== req.user.id) notifyTargets.add(existing.assignedTo);
        if (property) {
          if (property.managerId && property.managerId !== req.user.id) notifyTargets.add(property.managerId);
          if (property.ownerId && property.ownerId !== req.user.id) notifyTargets.add(property.ownerId);
        }
      }

      // Notify newly assigned person
      if (updates.assignedTo && updates.assignedTo !== existing.assignedTo && updates.assignedTo !== req.user.id) {
        notifyTargets.add(updates.assignedTo);
      }

      for (const targetId of Array.from(notifyTargets)) {
        const statusMsg = updates.status ? `Status changed to ${updates.status}` : "Updated";
        await storage.createNotification({
          userId: targetId,
          type: "maintenance_update",
          title: "Maintenance Request Updated",
          message: `${statusMsg}: ${existing.title}`,
          relatedId: existing.id,
          isRead: false,
        }, { propertyId: existing.propertyId });
      }

      res.json(role === "property_manager" ? updated : finance.hideUnchecked(updated));
    } catch (error) {
      next(error);
    }
  });

  // ------------------------------------------------------------
  // PAYMENTS — FIX (5): restrict POST; scope reads
  // ------------------------------------------------------------
  app.get("/api/payments", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);

      let paymentList;
      if (req.user.role === "tenant") {
        paymentList = await storage.getPaymentsByTenant(req.user.id);
      } else if (req.user.role === "landlord") {
        paymentList = await storage.getPaymentsByOwner(req.user.id);
      } else if (req.user.role === "property_manager") {
        paymentList = await storage.getPaymentsByManager(req.user.id);
      } else {
        return res.sendStatus(403);
      }

      res.json(paymentList);
    } catch (error) {
      next(error);
    }
  });

  // FIX (3)+(5): Only tenant (own) or manager/landlord (scoped unit) may POST payments.
  // Resolve & validate lease↔tenant↔unit↔property, canonical period + overlap, and
  // guard against duplicate non-failed records for the same tenant/unit/period.
  app.post("/api/payments", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);

      const role = req.user.role;
      if (role === "maintenance_staff") return res.sendStatus(403);

      // Paying a scheduled instalment: the instalment decides everything else.
      const instalmentId = req.body.instalmentId ? String(req.body.instalmentId) : null;
      let instalment = instalmentId ? await finance.getInstalment(instalmentId) : undefined;
      const instalmentLease = instalment && await storage.getLease(instalment.leaseId);
      if (instalmentId && !instalmentLease) return res.status(400).json({ error: "Rent instalment not found" });

      const unitId: string | undefined = instalmentLease?.unitId ?? req.body.unitId;
      if (!unitId) return res.status(400).json({ error: "unitId is required" });

      const unit = await storage.getUnit(unitId);
      if (!unit) return res.status(400).json({ error: "Unit not found" });

      // Resolve the tenant. Never trust tenant-supplied tenantId/status/paid fields.
      let tenantId: string;
      let paymentStatus: string;
      if (role === "tenant") {
        if ((instalmentLease?.tenantId ?? unit.currentTenantId) !== req.user.id) return res.sendStatus(403);
        tenantId = req.user.id;
        paymentStatus = "pending"; // tenants can only record pending payments
      } else {
        if (!(await canAccessUnit(req.user.id, role, unitId))) return res.sendStatus(403);
        tenantId = instalmentLease?.tenantId ?? req.body.tenantId;
        if (!tenantId) return res.status(400).json({ error: "tenantId is required" });
        // Someone who has moved out can still pay what their lease left owing.
        if (!instalmentLease && unit.currentTenantId !== tenantId) {
          return res.status(400).json({ error: "Tenant is not assigned to this unit" });
        }
        paymentStatus = req.body.status === "completed" || req.body.status === "failed"
          ? req.body.status
          : "pending";
      }

      // Canonical period is required and must be a real month.
      const period: string = instalment ? instalment.dueDate.slice(0, 7) : req.body.period;
      if (typeof period !== "string" || !CANONICAL_PERIOD_REGEX.test(period)) {
        return res.status(400).json({ error: "period must be a canonical YYYY-MM value" });
      }

      // Resolve/validate lease link: lease must belong to this tenant+unit+property,
      // must not be a draft, and its date range must overlap the payment period.
      // The billing month uses the same Africa/Lagos half-open boundaries as the
      // financial summary (UTC+1, no DST), NOT a plain UTC month.
      const LAGOS_OFFSET_MS = 1 * 60 * 60 * 1000;
      const DAY_MS = 24 * 60 * 60 * 1000;
      const [pYearStr, pMonthStr] = period.split("-");
      const pYear = Number(pYearStr);
      const pMonth0 = Number(pMonthStr) - 1;
      const periodStartMs = Date.UTC(pYear, pMonth0, 1, 0, 0, 0, 0) - LAGOS_OFFSET_MS;
      const periodEndMs = Date.UTC(pYear, pMonth0 + 1, 1, 0, 0, 0, 0) - LAGOS_OFFSET_MS;

      // Effective exclusive end: inclusive endDate (+1 day) capped by exact terminatedAt.
      const leaseEffectiveEnd = (endDate: Date | null, terminatedAt: Date | null): number => {
        const byEnd = endDate ? endDate.getTime() + DAY_MS : Number.POSITIVE_INFINITY;
        const byTerm = terminatedAt ? terminatedAt.getTime() : Number.POSITIVE_INFINITY;
        return Math.min(byEnd, byTerm);
      };
      const leaseOverlapsPeriod = (lease: {
        startDate: Date;
        endDate: Date | null;
        terminatedAt: Date | null;
      }): boolean => {
        const ls = lease.startDate.getTime();
        const le = leaseEffectiveEnd(lease.endDate ?? null, lease.terminatedAt ?? null);
        return ls < periodEndMs && le > periodStartMs;
      };

      let leaseId: string | null = instalment?.leaseId ?? req.body.leaseId ?? null;
      let leaseRent: string;

      if (leaseId) {
        const lease = await storage.getLease(leaseId);
        if (
          !lease ||
          lease.tenantId !== tenantId ||
          lease.unitId !== unitId ||
          lease.propertyId !== unit.propertyId
        ) {
          return res.status(400).json({ error: "Lease does not match tenant, unit and property" });
        }
        if (lease.status === "draft") {
          return res.status(400).json({ error: "Cannot record a payment against a draft lease" });
        }
        if (instalment ? finance.isCancelled(instalment, lease) : !leaseOverlapsPeriod(lease)) {
          return res.status(400).json({ error: "Lease does not cover the payment period" });
        }
        leaseRent = lease.rentAmount;
      } else {
        // Resolve exactly one non-draft lease matching tenant+unit+property and
        // overlapping the billing month. Reject if none or ambiguous.
        const unitLeases = await storage.getLeasesByUnit(unitId);
        const candidates = unitLeases.filter(
          (l) =>
            l.status !== "draft" &&
            l.tenantId === tenantId &&
            l.propertyId === unit.propertyId &&
            leaseOverlapsPeriod(l),
        );
        if (candidates.length === 0) {
          return res.status(400).json({
            error: "No non-draft lease matches this tenant, unit and billing period",
          });
        }
        if (candidates.length > 1) {
          return res.status(409).json({
            error: "Multiple leases match this tenant, unit and billing period; specify leaseId",
          });
        }
        leaseId = candidates[0].id;
        leaseRent = candidates[0].rentAmount;
      }

      if (!instalment) {
        const schedule = await finance.getInstalments([leaseId]);
        if (schedule.length) {
          const due = schedule.filter((row) => row.dueDate.slice(0, 7) === period);
          if (due.length !== 1) return res.status(400).json({ error: "Choose which rent instalment this payment is for" });
          instalment = due[0];
        }
      }

      // Without a schedule, a tenant declares that the month's rent was paid and
      // doesn't set the figure. Scheduled rent can be paid in parts, up to what
      // is left on the instalment.
      if (!instalment && role === "tenant" && Number(req.body.amount) !== Number(leaseRent)) {
        return res.status(400).json({
          error: "The amount must match your rent. Ask your property manager to record a different amount.",
        });
      }

      // Duplicate guard: no existing non-failed record for tenant/unit/period.
      const duplicate = instalment ? undefined : await storage.findDuplicatePayment(tenantId, unitId, period);
      if (duplicate) {
        return res.status(409).json({ error: "A payment for this tenant, unit and period already exists" });
      }

      // Only these fields come from the client. In particular isDemo, which hides
      // a payment from every total, can never be set through the API.
      const { amount, paymentMethod, reference, notes, dueDate, paidAmount } = req.body;
      const parsed = insertPaymentSchema.safeParse({
        amount,
        paymentMethod,
        reference,
        notes,
        dueDate,
        ...(role === "tenant" ? {} : { paidAmount }),
        isDemo: false,
        tenantId,
        unitId,
        leaseId,
        instalmentId: instalment?.id ?? null,
        period,
        status: paymentStatus,
        recordedBy: req.user.id,
      });

      if (!parsed.success) return res.status(400).json({ error: parsed.error.issues });

      const payment = await finance.createRentPayment(parsed.data, req.user.id);
      if (role === "tenant") {
        const property = await storage.getProperty(unit.propertyId);
        const reviewers = new Set([property?.managerId, property?.ownerId].filter((id): id is string => !!id));
        for (const userId of Array.from(reviewers)) {
          await storage.createNotification({
            userId, type: "payment", title: "Rent payment to check",
            message: `${req.user.name} says they paid ₦${Number(payment.amount).toLocaleString("en-NG")} for unit ${unit.unitNumber}, ${property?.name}`,
            relatedId: payment.id, isRead: false,
          }, { propertyId: unit.propertyId });
        }
      } else if (payment.status === "pending" && payment.enteredBy && payment.verifiedAt === null && paymentStatus === "completed") {
        const property = await storage.getProperty(unit.propertyId);
        await askForCheck(req.user.id, unit.propertyId, payment.paidAmount ?? payment.amount, "Rent payment", `₦${Number(payment.paidAmount ?? payment.amount).toLocaleString("en-NG")} for unit ${unit.unitNumber}, ${property?.name}`, payment.id);
      } else if (payment.status === "completed") {
        await notifyTenantOfPayment(payment);
      }
      res.status(201).json(payment);
    } catch (error) {
      if (error instanceof finance.FinanceError) return res.status(error.status).json({ error: error.message });
      const cause = databaseError(error);
      if (cause?.code === "23505" && cause.constraint === "payments_tenant_unit_period_non_failed_uniq") {
        return res.status(409).json({
          error: "A payment for this tenant, unit and period already exists",
        });
      }
      next(error);
    }
  });

  app.patch("/api/payments/:id", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      if (req.user.role !== "property_manager" && req.user.role !== "landlord") {
        return res.sendStatus(403);
      }

      const payment = await storage.getPayment(req.params.id);
      if (!payment) return res.sendStatus(404);
      if (!(await canAccessUnit(req.user.id, req.user.role, payment.unitId))) {
        return res.sendStatus(403);
      }

      const parsed = updatePaymentSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.issues });

      // A payment already verified (completed/failed) is fully immutable — no
      // field, not just status, may be changed after the fact.
      if (payment.status !== "pending") {
        return res.status(409).json({ error: "Verified payment outcomes cannot be reopened" });
      }

      const updates: Partial<typeof payment> = { ...parsed.data } as Partial<typeof payment>;
      if (updates.status && !["completed", "failed"].includes(updates.status)) {
        return res.status(409).json({ error: "Only pending payments can be approved or rejected" });
      }
      const updated = await finance.updateRentPayment(payment.id, updates, req.user.id);
      if (updated.status !== "pending") await notifyTenantOfPayment(updated);
      res.json(updated);
    } catch (error) {
      if (error instanceof finance.FinanceError) return res.status(error.status).json({ error: error.message });
      next(error);
    }
  });

  registerFinanceRoutes(app);
  registerAppRoutes(app);
  registerShortletRoutes(app);
  registerHotelRoutes(app);
  registerRenewalRoutes(app);
  registerTeamRoutes(app);

  // ------------------------------------------------------------
  // FINANCIAL SUMMARY
  // ------------------------------------------------------------
  app.get("/api/financial-summary", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      if (req.user.role !== "landlord" && req.user.role !== "property_manager") return res.sendStatus(403);

      const period = typeof req.query.period === "string" ? req.query.period : undefined;
      // FIX (3): enforce a strict, real calendar month (rejects e.g. 2024-13).
      if (period && !CANONICAL_PERIOD_REGEX.test(period)) {
        return res.status(400).json({ error: "period must be a canonical YYYY-MM value" });
      }

      const summary = await storage.getFinancialSummary(req.user.id, req.user.role, period);
      res.json(summaryFor(summary));
    } catch (error) {
      next(error);
    }
  });

  // ------------------------------------------------------------
  // MESSAGES — FIX (5): scope mark-read to sender or receiver
  // ------------------------------------------------------------
  app.get("/api/messages", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      const msgs = await storage.getMessagesByUser(req.user.id);
      res.json(msgs);
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/messages", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);

      const parsed = insertMessageSchema.safeParse({
        ...req.body,
        senderId: req.user.id,
      });

      if (!parsed.success) return res.status(400).json({ error: parsed.error.issues });

      // FIX (7): validate the recipient exists and has an allowed relationship
      // with the sender; reject unrelated / cross-portfolio recipients.
      if (parsed.data.receiverId === req.user.id) {
        return res.status(400).json({ error: "Cannot message yourself" });
      }
      const receiver = await storage.getUser(parsed.data.receiverId);
      if (!receiver) return res.status(400).json({ error: "Recipient not found" });
      const allowed = await canMessageRecipient(
        { id: req.user.id, role: req.user.role },
        { id: receiver.id, role: receiver.role },
      );
      if (!allowed) return res.status(403).json({ error: "You cannot message this recipient" });

      const message = await storage.createMessage(parsed.data);

      await storage.createNotification({
        userId: parsed.data.receiverId,
        type: "message",
        title: "New Message",
        message: `New message from ${req.user.name}`,
        relatedId: message.id,
        isRead: false,
      });

      res.status(201).json(message);
    } catch (error) {
      next(error);
    }
  });

  // FIX (5): mark-read only if user is sender or receiver
  app.patch("/api/messages/:id/read", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);

      const message = await storage.getMessage(req.params.id);
      if (!message) return res.sendStatus(404);
      if (message.senderId !== req.user.id && message.receiverId !== req.user.id) return res.sendStatus(403);

      const updated = await storage.updateMessage(req.params.id, { isRead: true });
      res.json(updated);
    } catch (error) {
      next(error);
    }
  });

  // ------------------------------------------------------------
  // NOTIFICATIONS — FIX (5): scope mark-read to owner
  // ------------------------------------------------------------
  app.get("/api/notifications", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      const notifs = await storage.getNotificationsByUser(req.user.id);
      res.json(notifs);
    } catch (error) {
      next(error);
    }
  });

  app.patch("/api/notifications/:id/read", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);

      // FIX (5): verify notification belongs to the authenticated user
      const notification = await storage.getNotification(req.params.id);
      if (!notification) return res.sendStatus(404);
      if (notification.userId !== req.user.id) return res.sendStatus(403);

      const updated = await storage.updateNotification(req.params.id, { isRead: true });
      res.json(updated);
    } catch (error) {
      next(error);
    }
  });

  // ------------------------------------------------------------
  // TENANTS
  // ------------------------------------------------------------
  app.get("/api/tenants", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);

      let tenants;
      if (req.user.role === "property_manager") {
        tenants = await storage.getTenantsByManager(req.user.id);
      } else if (req.user.role === "landlord") {
        tenants = await storage.getTenantsByOwner(req.user.id);
      } else {
        return res.sendStatus(403);
      }
      tenants = [...tenants, ...(await storage.getTenantsWithoutUnit(req.user.id, req.user.role))];

      // Never expose passwords — tenant rows come from storage but include user fields
      res.json(tenants.map(sanitizeUser));
    } catch (error) {
      next(error);
    }
  });

  // FIX (6): Secure POST /api/tenants — manager/landlord creates tenant without session takeover
  app.post("/api/tenants", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      if (req.user.role !== "property_manager" && req.user.role !== "landlord") {
        return res.sendStatus(403);
      }

      const { phone, unitId, leaseStart, leaseEnd, rentAmount, depositAmount } = req.body;

      const identity = z
        .object({ name: z.string().trim().min(1), email: z.string().trim().email() })
        .safeParse(req.body);
      if (!identity.success) {
        return res.status(400).json({ error: "A name and a valid email are required" });
      }
      const { name, email } = identity.data;

      // FIX (4): parse ISO dates safely.
      const parseDate = (v: any): Date | null => {
        if (v === null || v === undefined || v === "") return null;
        const d = new Date(v);
        return isNaN(d.getTime()) ? null : d;
      };
      const leaseStartDate = parseDate(leaseStart);
      const leaseEndDate = parseDate(leaseEnd);

      let selectedUnit = null;
      if (unitId) {
        const ok = await canAccessUnit(req.user.id, req.user.role, unitId);
        if (!ok) {
          return res.status(403).json({ error: "Unit not accessible" });
        }
        selectedUnit = await storage.getUnit(unitId);
        if (!selectedUnit || selectedUnit.status !== "vacant" || selectedUnit.currentTenantId) {
          return res.status(409).json({ error: "Unit is no longer available" });
        }
        if (selectedUnit.rentalType !== "tenancy") return res.status(409).json({ error: NOT_FOR_TENANCY });
        // FIX (4): assigning a unit requires a lease start date (lease is mandatory).
        if (!leaseStartDate) {
          return res.status(400).json({ error: "leaseStart is required when assigning a unit" });
        }
        if (leaseEndDate && leaseEndDate.getTime() < leaseStartDate.getTime()) {
          return res.status(400).json({ error: "leaseEnd must be on or after leaseStart" });
        }
      }

      let rent: ReturnType<typeof finance.rentTerms> | undefined;
      if (selectedUnit && leaseStartDate) {
        const amounts = insertLeaseSchema.pick({ rentAmount: true, depositAmount: true })
          .safeParse({ rentAmount: rentAmount ?? selectedUnit.rentAmount, depositAmount });
        if (!amounts.success) return res.status(400).json({ error: amounts.error.issues });
        rent = finance.rentTerms(req.body, { startDate: leaseStartDate, endDate: leaseEndDate, rentAmount: amounts.data.rentAmount });
      }

      // Check email uniqueness
      const existing = await storage.getUserByEmail(email);
      if (existing) return res.status(400).json({ error: "User with this email already exists" });

      // Always generated: the inviter never chooses someone else's password.
      const plainPassword = randomBytes(8).toString("hex");
      const hashedPwd = await hashPassword(plainPassword);

      // FIX (4): create tenant + unit assignment + required lease atomically.
      let result;
      try {
        result = await storage.createTenantWithLease({
          tenant: {
            name,
            email,
            phone: phone ?? null,
            role: "tenant",
            password: hashedPwd,
            profilePhotoUrl: null,
            invitedBy: req.user.id,
          },
          unitId: unitId || undefined,
          unitLeaseStart: leaseStartDate,
          unitLeaseEnd: leaseEndDate,
          instalments: rent?.instalments,
          lease: unitId && selectedUnit && leaseStartDate && rent
            ? {
                unitId,
                tenantId: "", // set inside the transaction
                propertyId: selectedUnit.propertyId,
                startDate: leaseStartDate,
                endDate: leaseEndDate,
                rentAmount: rent.rentAmount,
                rentFrequency: rent.rentFrequency,
                depositAmount: depositAmount ?? null,
                status: "active",
                signedAt: new Date(),
                createdBy: req.user.id,
                notes: null,
                noticeGivenAt: null,
                terminatedAt: null,
                terminationReason: null,
                renewalOfLeaseId: null,
              }
            : undefined,
        });
      } catch (e: any) {
        if (/no longer available|active or notice/i.test(e?.message ?? "")) {
          return res.status(409).json({ error: e.message });
        }
        throw e;
      }

      if (result.lease) await finance.fixLeaseTerms(result.lease.id);

      let propertyName: string | undefined;
      if (selectedUnit) {
        const property = await storage.getProperty(selectedUnit.propertyId);
        propertyName = property?.name;
      }
      const { sent: inviteEmailSent } = await sendInviteEmail({
        to: email,
        name,
        role: "tenant",
        temporaryPassword: plainPassword,
        invitedByName: req.user.name,
        propertyName,
      });

      // Return sanitized user + temp password metadata (never store plaintext)
      res.status(201).json({
        user: sanitizeUser(result.user),
        temporaryPassword: plainPassword, // caller should send to tenant securely
        inviteEmailSent,
        unit: result.unit,
        lease: result.lease,
      });
    } catch (error) {
      if (error instanceof finance.FinanceError) return res.status(error.status).json({ error: error.message });
      next(error);
    }
  });

  // ------------------------------------------------------------
  // PROPERTY ↔ MAINTENANCE-STAFF ROSTER (property-scoped)
  // ------------------------------------------------------------

  // FIX (B): scoped roster — only staff associated with THIS property.
  app.get("/api/properties/:propertyId/maintenance-staff", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      if (req.user.role !== "property_manager" && req.user.role !== "landlord") {
        return res.sendStatus(403);
      }
      const ok = await canAccessProperty(req.user.id, req.user.role, req.params.propertyId);
      if (!ok) return res.sendStatus(403);

      const staff = await storage.getMaintenanceStaffByProperty(req.params.propertyId);
      res.json(staff.map(sanitizeUser));
    } catch (error) {
      next(error);
    }
  });

  // FIX (B): add a staff member to a property's roster by EXACT email.
  app.post("/api/properties/:propertyId/maintenance-staff", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      if (req.user.role !== "property_manager" && req.user.role !== "landlord") {
        return res.sendStatus(403);
      }
      const ok = await canAccessProperty(req.user.id, req.user.role, req.params.propertyId);
      if (!ok) return res.sendStatus(403);

      const parsed = addPropertyStaffSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.issues });

      // Exact-email resolution — no global directory browsing.
      let staffUser = await storage.getUserByEmail(parsed.data.email);
      let temporaryPassword: string | undefined;
      if (staffUser) {
        if (staffUser.role !== "maintenance_staff") {
          return res.status(400).json({ error: "That email belongs to an account that isn't maintenance staff" });
        }
      } else {
        if (!parsed.data.name) {
          return res.status(400).json({
            error: "A name is required to invite a new maintenance staff account",
          });
        }
        const invited = await createInvitedAccount("maintenance_staff", parsed.data.name, parsed.data.email, req.user.id);
        staffUser = invited.user;
        temporaryPassword = invited.temporaryPassword;
      }

      const assignment = await storage.createPropertyStaffAssignment(
        req.params.propertyId,
        staffUser.id,
        req.user.id,
      );

      // Notify the staff member they have been added to the property.
      const property = await storage.getProperty(req.params.propertyId);
      await storage.createNotification({
        userId: staffUser.id,
        type: "staff_assignment",
        title: "Added to Property",
        message: `You have been added to ${property?.name ?? "a property"} for maintenance work.`,
        relatedId: req.params.propertyId,
        isRead: false,
      });

      let inviteEmailSent = false;
      if (temporaryPassword) {
        const result = await sendInviteEmail({
          to: staffUser.email,
          name: staffUser.name,
          role: "maintenance_staff",
          temporaryPassword,
          invitedByName: req.user.name,
          propertyName: property?.name,
        });
        inviteEmailSent = result.sent;
      }

      res.status(201).json({ assignment, staff: sanitizeUser(staffUser), temporaryPassword, inviteEmailSent });
    } catch (error) {
      next(error);
    }
  });

  // ------------------------------------------------------------
  // DASHBOARD STATS
  // ------------------------------------------------------------
  app.get("/api/dashboard/stats", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      const stats = await storage.getDashboardStats(req.user.id, req.user.role);
      res.json(stats);
    } catch (error) {
      next(error);
    }
  });

  // ------------------------------------------------------------
  // PHOTO UPLOAD — property and repair photos (not identity documents)
  // ------------------------------------------------------------
  app.post("/api/upload", requireAuth, parseUpload(upload.single("file")), async (req, res, next) => {
    try {
      if (!req.file) return res.status(400).json({ error: "No file uploaded" });
      const type = detectImage(req.file.buffer);
      if (!type) return res.status(400).json({ error: NOT_AN_IMAGE });
      res.json(await storePhoto(req.file.buffer, type));
    } catch (error) {
      next(error);
    }
  });

  // ------------------------------------------------------------
  // KYC — identity verification for tenants and maintenance staff
  // ------------------------------------------------------------

  const alreadySubmitted = (status: string) =>
    status === "approved" ? "Your account is already verified" : "Your verification is already pending review";

  app.post("/api/kyc/submit", requireAuth, parseUpload(upload.single("file")), async (req, res, next) => {
    try {
      const user = req.user!;
      if (user.role !== "tenant" && user.role !== "maintenance_staff") return res.sendStatus(403);
      if (user.kycStatus === "pending" || user.kycStatus === "approved") {
        return res.status(409).json({ error: alreadySubmitted(user.kycStatus) });
      }
      if (!req.file) return res.status(400).json({ error: "A document is required" });
      const type = detectImage(req.file.buffer);
      if (!type) return res.status(400).json({ error: NOT_AN_IMAGE });

      const updated = await storage.submitKycDocument(user.id, req.file.buffer, type.mime);
      if (!updated) return res.status(409).json({ error: alreadySubmitted("pending") });
      res.json(sanitizeUser(updated));
    } catch (error) {
      next(error);
    }
  });

  // The only way to read an identity document: its owner, or someone entitled
  // to review that person.
  app.get("/api/kyc/:userId/document", requireAuth, async (req, res, next) => {
    try {
      const target = await storage.getUser(req.params.userId);
      // 404 rather than 403, so this doesn't confirm which accounts exist.
      if (!target) return res.sendStatus(404);
      if (target.id !== req.user!.id && !(await canReviewIdentity(req.user!, target))) return res.sendStatus(404);

      res.setHeader("Cache-Control", "private, no-store");
      res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");

      const document = await storage.getKycDocument(target.id);
      if (document) {
        res.setHeader("Content-Disposition", "inline");
        return res.type(document.contentType).send(document.data);
      }

      // Submitted before private storage existed.
      const legacy = target.kycDocumentUrl ?? "";
      if (/^\/uploads\/[0-9a-f]{32}\.(jpe?g|png|gif|webp)$/i.test(legacy)) {
        return res.sendFile(legacy.slice("/uploads/".length), { root: uploadsDir, cacheControl: false }, (error) => {
          if (error && !res.headersSent) res.sendStatus(404);
        });
      }
      if (/^https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\//i.test(legacy)) return res.redirect(legacy);
      res.sendStatus(404);
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/kyc/pending", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      if (req.user.role !== "property_manager" && req.user.role !== "landlord") {
        return res.sendStatus(403);
      }

      const scopedTenants =
        req.user.role === "property_manager"
          ? await storage.getTenantsByManager(req.user.id)
          : await storage.getTenantsByOwner(req.user.id);
      const invitedTenants = await storage.getTenantsInvitedBy(req.user.id);
      const tenantsById = new Map<string, any>();
      for (const t of [...scopedTenants, ...invitedTenants]) tenantsById.set(t.id, t);

      const pendingTenants = Array.from(tenantsById.values())
        .filter((t: any) => t.kycStatus === "pending")
        .map(sanitizeUser);

      const propertyIds = Array.from(await accessiblePropertyIds(req.user.id, req.user.role));
      const staff = await storage.getPendingKycStaffForProperties(propertyIds);

      res.json({ tenants: pendingTenants, staff: staff.map(sanitizeUser) });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/kyc/:userId/review", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      if (req.user.role !== "property_manager" && req.user.role !== "landlord") {
        return res.sendStatus(403);
      }

      const target = await storage.getUser(req.params.userId);
      if (!target) return res.sendStatus(404);
      if (target.role !== "tenant" && target.role !== "maintenance_staff") {
        return res.sendStatus(403);
      }

      if (!(await canReviewIdentity(req.user, target))) return res.sendStatus(403);

      if (target.kycStatus !== "pending") {
        return res.status(409).json({ error: "This account has no pending verification to review" });
      }

      const parsed = kycReviewSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.issues });

      const updated = await storage.updateUser(target.id, {
        kycStatus: parsed.data.approve ? "approved" : "rejected",
        kycReviewedAt: new Date(),
        kycReviewedBy: req.user.id,
        kycRejectionReason: parsed.data.approve ? null : (parsed.data.reason || "Not specified"),
      });

      await storage.createNotification({
        userId: target.id,
        type: "kyc_review",
        title: parsed.data.approve ? "Verification Approved" : "Verification Rejected",
        message: parsed.data.approve
          ? "Your identity verification has been approved."
          : `Your identity verification was rejected: ${parsed.data.reason || "Not specified"}`,
        relatedId: null,
        isRead: false,
      });

      res.json(sanitizeUser(updated));
    } catch (error) {
      next(error);
    }
  });

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "API route not found" });
  });

  const httpServer = createServer(app);
  return httpServer;
}

// Local helper: get the unit where this tenant is currently assigned
async function db_getUnitForTenant(tenantId: string) {
  const allUnits = await storage.getUnits();
  return allUnits.find((u) => u.currentTenantId === tenantId) ?? null;
}
