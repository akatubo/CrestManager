import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { setupAuth } from "./auth";
import { seedSampleProperties } from "./sample-data";
import multer from "multer";
import path from "path";
import { 
  insertPropertySchema, 
  insertUnitSchema, 
  insertMaintenanceRequestSchema,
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

      const unit = await storage.updateUnit(req.params.id, req.body);
      res.json(unit);
    } catch (error) {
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

      console.log("Creating maintenance request with data:", req.body);
      console.log("User:", req.user);

      const photos = req.files ? (req.files as Express.Multer.File[]).map(file => file.filename) : [];
      
      const validatedData = insertMaintenanceRequestSchema.parse({
        ...req.body,
        photos,
        requestedBy: req.user.id,
      });

      const request = await storage.createMaintenanceRequest(validatedData);
      console.log("Created maintenance request:", request);
      
      // Get property details to find landlord and manager
      const property = await storage.getProperty(validatedData.propertyId);
      console.log("Property details:", property);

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
          console.log("Created notification for property manager:", property.managerId);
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
          console.log("Created notification for landlord:", property.ownerId);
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

      const request = await storage.updateMaintenanceRequest(req.params.id, req.body);
      res.json(request);
    } catch (error) {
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
