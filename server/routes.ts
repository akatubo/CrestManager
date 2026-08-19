import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { hashPassword, setupAuth } from "./auth";
import { seedSampleProperties } from "./sample-data";
import multer from "multer";
import path from "path";
import { 
  insertPropertySchema, 
  insertUnitSchema, 
  insertPaymentSchema,
  insertMessageSchema,
} from "@shared/schema";
import { z } from "zod";

// Configure multer for file uploads
const upload = multer({
  dest: "uploads/",
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB limit
  },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith("image/")) {
      cb(null, true);
    } else {
      cb(new Error("Only image files are allowed"));
    }
  },
});

export async function registerRoutes(app: Express): Promise<Server> {
  // Setup authentication routes
  setupAuth(app);

  // Sample data endpoint for development
  app.post("/api/seed-properties", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      await seedSampleProperties(req.user.id);
      res.json({ message: "Sample properties created successfully" });
    } catch (error) {
      next(error);
    }
  });

  // Properties routes
  app.get("/api/properties", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      
      let properties;
      if (req.user.role === "property_manager") {
        properties = await storage.getPropertiesByManager(req.user.id);
      } else if (req.user.role === "landlord") {
        properties = await storage.getPropertiesByOwner(req.user.id);
      } else {
        properties = await storage.getProperties();
      }

      res.json(properties);
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/properties/:id", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      
      const property = await storage.getProperty(req.params.id);
      if (!property) return res.sendStatus(404);

      res.json(property);
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/properties", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      if (req.user.role !== "property_manager" && req.user.role !== "landlord") {
        return res.sendStatus(403);
      }

      const validatedData = insertPropertySchema.parse({
        ...req.body,
        ownerId: req.user.role === "landlord" ? req.user.id : req.body.ownerId,
        managerId: req.user.role === "property_manager" ? req.user.id : req.body.managerId,
      });
      const property = await storage.createProperty(validatedData);
      res.status(201).json(property);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      next(error);
    }
  });

  // Units routes
  app.get("/api/properties/:propertyId/units", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      
      const units = await storage.getUnitsByProperty(req.params.propertyId);
      res.json(units);
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/properties/:propertyId/units", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      if (req.user.role !== "property_manager") return res.sendStatus(403);

      const property = await storage.getProperty(req.params.propertyId);
      if (!property) return res.sendStatus(404);
      if (property.managerId !== req.user.id) return res.sendStatus(403);

      const validatedData = insertUnitSchema.parse({
        ...req.body,
        propertyId: req.params.propertyId,
      });
      
      const unit = await storage.createUnit(validatedData);
      res.status(201).json(unit);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      next(error);
    }
  });

  app.patch("/api/units/:id", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      if (req.user.role !== "property_manager") return res.sendStatus(403);

      const unit = await storage.getUnit(req.params.id);
      if (!unit) return res.sendStatus(404);
      const property = await storage.getProperty(unit.propertyId);
      if (!property || property.managerId !== req.user.id) return res.sendStatus(403);

      const updates = z.object({
        unitNumber: z.string().trim().min(1).optional(),
        floor: z.string().trim().nullable().optional(),
        type: z.enum(["apartment", "room", "house"]).optional(),
        rentAmount: z.string().regex(/^\d+(\.\d{1,2})?$/).optional(),
        status: z.enum(["vacant", "reserved"]).optional(),
      }).strict().parse(req.body);

      if (unit.currentTenantId && updates.status) {
        return res.status(400).json({ error: "A tenant is assigned to this unit. End the tenancy before changing availability." });
      }

      const updatedUnit = await storage.updateUnit(req.params.id, updates);
      res.json(updatedUnit);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      next(error);
    }
  });

  // Tenant onboarding is intentionally separate from self-registration so
  // managers stay signed in while creating a tenant account.
  app.post("/api/tenants", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      if (req.user.role !== "property_manager") return res.sendStatus(403);

      const payload = z.object({
        name: z.string().trim().min(1),
        email: z.string().trim().email(),
        phone: z.string().trim().optional(),
        password: z.string().min(8),
        unitId: z.string().min(1).optional(),
        leaseStart: z.string().datetime().optional(),
        leaseEnd: z.string().datetime().optional(),
      }).parse(req.body);

      const existingUser = await storage.getUserByEmail(payload.email);
      if (existingUser) {
        return res.status(409).json({ error: "A user with this email already exists" });
      }

      let assignedUnit;
      if (payload.unitId) {
        assignedUnit = await storage.getUnit(payload.unitId);
        if (!assignedUnit) return res.status(400).json({ error: "Select a valid unit" });
        const property = await storage.getProperty(assignedUnit.propertyId);
        if (!property || property.managerId !== req.user.id) return res.sendStatus(403);
        if (assignedUnit.status !== "vacant") {
          return res.status(409).json({ error: "This unit is no longer available" });
        }
      }

      const tenantData = {
        name: payload.name,
        email: payload.email,
        phone: payload.phone,
        password: await hashPassword(payload.password),
        role: "tenant",
      } as const;

      const tenant = assignedUnit
        ? await storage.createTenantAndAssignUnit({
            tenant: tenantData,
            unitId: assignedUnit.id,
            managerId: req.user.id,
            leaseStart: payload.leaseStart ? new Date(payload.leaseStart) : null,
            leaseEnd: payload.leaseEnd ? new Date(payload.leaseEnd) : null,
          })
        : await storage.createUser(tenantData);

      const { password, ...safeTenant } = tenant;
      res.status(201).json(safeTenant);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      if (error instanceof Error && error.message === "UNIT_NOT_AVAILABLE") {
        return res.status(409).json({ error: "This unit is no longer available" });
      }
      next(error);
    }
  });

  // Maintenance requests routes
  app.get("/api/maintenance", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);

      let requests;
      if (req.user.role === "tenant") {
        requests = await storage.getMaintenanceRequestsByTenant(req.user.id);
      } else if (req.user.role === "maintenance_staff") {
        requests = await storage.getMaintenanceRequestsByAssignee(req.user.id);
      } else if (req.user.role === "property_manager") {
        requests = await storage.getMaintenanceRequestsByManager(req.user.id);
      } else {
        requests = await storage.getMaintenanceRequests();
      }

      res.json(requests);
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/maintenance", upload.array("photos", 5), async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      if (req.user.role !== "tenant") return res.sendStatus(403);

      const tenantUnit = await storage.getUnitByTenant(req.user.id);
      if (!tenantUnit) {
        return res.status(400).json({ error: "You need an assigned unit before submitting a maintenance request" });
      }

      const photos = req.files ? (req.files as Express.Multer.File[]).map(file => file.filename) : [];

      const tenantRequest = z.object({
        title: z.string().trim().min(1),
        description: z.string().trim().min(1),
        category: z.string().trim().min(1),
        priority: z.enum(["low", "medium", "high"]).default("medium"),
        location: z.string().trim().min(1),
        photos: z.array(z.string()).optional(),
      }).strict().parse(req.body);

      const validatedData = {
        ...tenantRequest,
        photos,
        requestedBy: req.user.id,
        unitId: tenantUnit.id,
        propertyId: tenantUnit.propertyId,
        assignedTo: null,
        status: "open" as const,
      };

      const request = await storage.createMaintenanceRequest(validatedData);
      
      // Get property details to find landlord and manager
      const property = await storage.getProperty(validatedData.propertyId);

      if (property) {
        // Create notifications for property manager
        if (property.managerId) {
          await storage.createNotification({
            userId: property.managerId,
            type: "maintenance_request",
            title: "New Maintenance Request",
            message: `New ${validatedData.priority} priority request: ${validatedData.title}`,
            relatedId: request.id,
          });
        }

        // Create notifications for landlord (owner)
        if (property.ownerId && property.ownerId !== property.managerId) {
          await storage.createNotification({
            userId: property.ownerId,
            type: "maintenance_request",
            title: "New Maintenance Request",
            message: `New ${validatedData.priority} priority request: ${validatedData.title}`,
            relatedId: request.id,
          });
        }
      }

      res.status(201).json(request);
    } catch (error) {
      console.error("Maintenance request creation error:", error);
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      next(error);
    }
  });

  app.patch("/api/maintenance/:id", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);

      const request = await storage.getMaintenanceRequest(req.params.id);
      if (!request) return res.sendStatus(404);

      const updates = z.object({
        assignedTo: z.string().min(1).optional(),
        status: z.enum(["open", "in_progress", "closed"]).optional(),
      }).strict().parse(req.body);

      const property = await storage.getProperty(request.propertyId);
      if (!property) return res.status(400).json({ error: "The request property could not be found" });

      const isPortfolioLead =
        (req.user.role === "property_manager" && property.managerId === req.user.id) ||
        (req.user.role === "landlord" && property.ownerId === req.user.id);
      const isAssignedStaff =
        req.user.role === "maintenance_staff" && request.assignedTo === req.user.id;

      let persistedUpdates: Partial<typeof request>;

      if (isAssignedStaff) {
        if (!updates.status || updates.assignedTo) {
          return res.status(403).json({ error: "Maintenance staff can only update the status of assigned work orders" });
        }

        const allowedTransition =
          (request.status === "open" && updates.status === "in_progress") ||
          (request.status === "in_progress" && updates.status === "closed");
        if (!allowedTransition) {
          return res.status(400).json({ error: "That work-order status change is not allowed" });
        }

        persistedUpdates = {
          status: updates.status,
          closedAt: updates.status === "closed" ? new Date() : null,
        };
      } else if (isPortfolioLead) {
        if (!updates.assignedTo || updates.status) {
          return res.status(400).json({ error: "Portfolio leads can assign a maintenance staff member to an open work order" });
        }
        if (request.status !== "open") {
          return res.status(400).json({ error: "Only open work orders can be assigned" });
        }

        const assignee = await storage.getUser(updates.assignedTo);
        if (!assignee || assignee.role !== "maintenance_staff") {
          return res.status(400).json({ error: "Select a valid maintenance staff member" });
        }

        persistedUpdates = {
          assignedTo: updates.assignedTo,
          status: "open",
          closedAt: null,
        };
      } else {
        return res.sendStatus(403);
      }

      const updatedRequest = await storage.updateMaintenanceRequest(req.params.id, persistedUpdates);

      if (persistedUpdates.assignedTo) {
        await storage.createNotification({
          userId: persistedUpdates.assignedTo,
          type: "maintenance_assignment",
          title: "New work order assigned",
          message: `"${request.title}" has been assigned to you.`,
          relatedId: updatedRequest.id,
        });
      }

      if (isAssignedStaff && persistedUpdates.status) {
        const statusLabel = persistedUpdates.status === "in_progress" ? "in progress" : "completed";
        const recipients = new Set(
          [request.requestedBy, property.managerId, property.ownerId].filter(
            (id): id is string => Boolean(id) && id !== req.user.id,
          ),
        );
        await Promise.all(
          Array.from(recipients).map((userId) =>
            storage.createNotification({
              userId,
              type: "maintenance_update",
              title: "Work order updated",
              message: `"${request.title}" is now ${statusLabel}.`,
              relatedId: updatedRequest.id,
            }),
          ),
        );
      }

      res.json(updatedRequest);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      next(error);
    }
  });

  // Payments routes
  app.get("/api/payments", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);

      let payments;
      if (req.user.role === "tenant") {
        payments = await storage.getPaymentsByTenant(req.user.id);
      } else {
        payments = await storage.getPayments();
      }

      res.json(payments);
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/payments", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);

      const validatedData = insertPaymentSchema.parse({
        ...req.body,
        tenantId: req.user.id,
      });

      const payment = await storage.createPayment(validatedData);
      res.status(201).json(payment);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      next(error);
    }
  });

  // Messages routes
  app.get("/api/messages", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      
      const messages = await storage.getMessagesByUser(req.user.id);
      res.json(messages);
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/messages", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);

      const validatedData = insertMessageSchema.parse({
        ...req.body,
        senderId: req.user.id,
      });

      const message = await storage.createMessage(validatedData);
      
      // Create notification for receiver
      await storage.createNotification({
        userId: validatedData.receiverId,
        type: "message",
        title: "New Message",
        message: `New message from ${req.user.name}`,
        relatedId: message.id,
      });

      res.status(201).json(message);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      next(error);
    }
  });

  // Notifications routes
  app.get("/api/notifications", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      
      const notifications = await storage.getNotificationsByUser(req.user.id);
      res.json(notifications);
    } catch (error) {
      next(error);
    }
  });

  app.patch("/api/notifications/:id/read", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      
      const notification = await storage.updateNotification(req.params.id, { isRead: true });
      res.json(notification);
    } catch (error) {
      next(error);
    }
  });

  // Mark message as read
  app.patch("/api/messages/:id/read", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      
      const message = await storage.updateMessage(req.params.id, { isRead: true });
      res.json(message);
    } catch (error) {
      next(error);
    }
  });

  // Tenants routes
  app.get("/api/tenants", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      
      let tenants;
      if (req.user.role === "property_manager") {
        tenants = await storage.getTenantsByManager(req.user.id);
      } else if (req.user.role === "landlord") {
        // For landlords, get tenants from their properties
        tenants = await storage.getTenants();
        // Filter to only show tenants from landlord's properties
        tenants = tenants.filter(tenant => tenant.managerId === null || tenant.managerId === req.user.id);
      } else {
        tenants = await storage.getTenants();
      }
      
      res.json(tenants);
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/users/:role", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      if (req.user.role !== "property_manager") return res.sendStatus(403);
      
      const users = await storage.getUsersByRole(req.params.role);
      res.json(users);
    } catch (error) {
      next(error);
    }
  });

  // Dashboard stats
  app.get("/api/dashboard/stats", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      
      const stats = await storage.getDashboardStats(req.user.id, req.user.role);
      res.json(stats);
    } catch (error) {
      next(error);
    }
  });

  // File upload endpoint for maintenance photos
  app.post("/api/upload", upload.single("file"), (req, res) => {
    if (!req.file) {
      return res.status(400).json({ error: "No file uploaded" });
    }
    
    res.json({ filename: req.file.filename, path: req.file.path });
  });

  const httpServer = createServer(app);
  return httpServer;
}
