import passport from "passport";
import { Strategy as LocalStrategy } from "passport-local";
import { Express } from "express";
import session from "express-session";
import { scrypt, randomBytes, timingSafeEqual } from "crypto";
import { promisify } from "util";
import { storage } from "./storage";
import { User as SelectUser } from "@shared/schema";
import { z } from "zod";

declare global {
  namespace Express {
    interface User extends SelectUser {}
  }
}

const scryptAsync = promisify(scrypt);

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const buf = (await scryptAsync(password, salt, 64)) as Buffer;
  return `${buf.toString("hex")}.${salt}`;
}

export async function comparePasswords(supplied: string, stored: string): Promise<boolean> {
  const [hashed, salt] = stored.split(".");
  const hashedBuf = Buffer.from(hashed, "hex");
  const suppliedBuf = (await scryptAsync(supplied, salt, 64)) as Buffer;
  return timingSafeEqual(hashedBuf, suppliedBuf);
}

/** Strip password hash before sending user data to any client */
export function sanitizeUser(user: SelectUser): Omit<SelectUser, "password"> {
  const { password, ...safe } = user;
  return safe;
}

/**
 * Create an account on someone else's behalf (invited landlord or
 * maintenance staff) with a random temporary password. There is no
 * email-sending integration, so the plaintext password is returned once for
 * the inviter to share manually.
 */
export async function createInvitedAccount(
  role: "landlord" | "maintenance_staff",
  name: string,
  email: string,
  invitedBy: string,
): Promise<{ user: SelectUser; temporaryPassword: string }> {
  const temporaryPassword = randomBytes(8).toString("hex");
  const user = await storage.createUser({
    name,
    email,
    phone: null,
    profilePhotoUrl: null,
    role,
    password: await hashPassword(temporaryPassword),
    invitedBy,
  });
  return { user, temporaryPassword };
}

/** Public registration input — only self-service identity fields are accepted. */
const publicRegisterSchema = z.object({
  name: z.string().trim().min(1, "name is required"),
  email: z.string().trim().email("a valid email is required"),
  password: z.string().min(8, "password must be at least 8 characters"),
  phone: z.preprocess((v) => (v === "" ? undefined : v), z.string().trim().min(1).optional().nullable()),
  profilePhotoUrl: z.preprocess((v) => (v === "" ? undefined : v), z.string().trim().min(1).optional().nullable()),
});

/** Self-service profile edit — identity/role/password are out of scope here. */
const updateProfileSchema = z.object({
  name: z.string().trim().min(1, "name is required").optional(),
  phone: z.preprocess((v) => (v === "" ? undefined : v), z.string().trim().min(1).optional().nullable()),
  emailNotifications: z.boolean().optional(),
  smsNotifications: z.boolean().optional(),
  maintenanceAlerts: z.boolean().optional(),
  paymentReminders: z.boolean().optional(),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "current password is required"),
  newPassword: z.string().min(8, "password must be at least 8 characters"),
});

export function setupAuth(app: Express) {
  const isProduction = process.env.NODE_ENV === "production";

  // FIX (1): SESSION_SECRET is mandatory with no insecure fallback.
  const sessionSecret = process.env.SESSION_SECRET;
  if (!sessionSecret) {
    throw new Error("SESSION_SECRET must be set — refusing to start without a session secret.");
  }

  const sessionSettings: session.SessionOptions = {
    secret: sessionSecret,
    resave: false,
    saveUninitialized: false,
    store: storage.sessionStore,
    cookie: {
      secure: isProduction, // Secure cookies only over HTTPS in production
      httpOnly: true,
      sameSite: "lax",
      maxAge: 24 * 60 * 60 * 1000, // 24 hours
    },
  };

  app.set("trust proxy", 1);
  app.use(session(sessionSettings));
  app.use(passport.initialize());
  app.use(passport.session());

  passport.use(
    new LocalStrategy({ usernameField: "email" }, async (email, password, done) => {
      const user = await storage.getUserByEmail(email);
      if (!user || !(await comparePasswords(password, user.password))) {
        return done(null, false);
      } else {
        return done(null, user);
      }
    }),
  );

  passport.serializeUser((user, done) => done(null, user.id));
  passport.deserializeUser(async (id: string, done) => {
    const user = await storage.getUser(id);
    done(null, user);
  });

  app.post("/api/register", async (req, res, next) => {
    try {
      // FIX (1): validate only allowed identity fields; never trust a client-supplied role.
      const parsed = publicRegisterSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors });
      }

      const existingUser = await storage.getUserByEmail(parsed.data.email);
      if (existingUser) {
        return res.status(400).json({ error: "User with this email already exists" });
      }

      // Role is always forced to property_manager for public self-service
      // registration. Tenants and maintenance staff are invited (and must
      // complete KYC); landlords are created when a property manager links
      // an owner's email while creating a property.
      const user = await storage.createUser({
        name: parsed.data.name,
        email: parsed.data.email,
        phone: parsed.data.phone ?? null,
        profilePhotoUrl: parsed.data.profilePhotoUrl ?? null,
        role: "property_manager",
        password: await hashPassword(parsed.data.password),
      });

      req.login(user, (err) => {
        if (err) {
          return next(err);
        }
        res.status(201).json(sanitizeUser(user));
      });
    } catch (error) {
      res.status(500).json({ error: "Registration failed" });
    }
  });

  app.post("/api/login", (req, res, next) => {
    passport.authenticate("local", (err: any, user: any, info: any) => {
      if (err) {
        return res.status(500).json({ error: "Login failed" });
      }

      if (!user) {
        return res.status(400).json({ error: "Invalid email or password" });
      }

      req.login(user, (loginErr) => {
        if (loginErr) {
          return res.status(500).json({ error: "Login session failed" });
        }

        res.status(200).json(sanitizeUser(user));
      });
    })(req, res, next);
  });

  app.post("/api/logout", (req, res, next) => {
    req.logout((err) => {
      if (err) return next(err);
      res.sendStatus(200);
    });
  });

  app.get("/api/user", (req, res) => {
    if (!req.isAuthenticated()) return res.sendStatus(401);
    res.json(sanitizeUser(req.user as SelectUser));
  });

  app.patch("/api/user", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      const parsed = updateProfileSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.errors });

      const updates: Partial<SelectUser> = {};
      if (parsed.data.name !== undefined) updates.name = parsed.data.name;
      if ("phone" in parsed.data) updates.phone = parsed.data.phone ?? null;
      if (parsed.data.emailNotifications !== undefined) updates.emailNotifications = parsed.data.emailNotifications;
      if (parsed.data.smsNotifications !== undefined) updates.smsNotifications = parsed.data.smsNotifications;
      if (parsed.data.maintenanceAlerts !== undefined) updates.maintenanceAlerts = parsed.data.maintenanceAlerts;
      if (parsed.data.paymentReminders !== undefined) updates.paymentReminders = parsed.data.paymentReminders;

      const updated = await storage.updateUser(req.user.id, updates);
      res.json(sanitizeUser(updated));
    } catch (error) {
      next(error);
    }
  });

  app.patch("/api/user/password", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      const parsed = changePasswordSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.errors });

      const user = await storage.getUser(req.user.id);
      if (!user || !(await comparePasswords(parsed.data.currentPassword, user.password))) {
        return res.status(400).json({ error: "Current password is incorrect" });
      }

      await storage.updateUser(user.id, { password: await hashPassword(parsed.data.newPassword) });
      res.sendStatus(200);
    } catch (error) {
      next(error);
    }
  });
}
