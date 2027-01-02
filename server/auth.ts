import passport from "passport";
import { Strategy as LocalStrategy } from "passport-local";
import type { Express, Response } from "express";
import session from "express-session";
import { createHash, scrypt, randomBytes, timingSafeEqual } from "crypto";
import { promisify } from "util";
import { storage, normalizeEmail } from "./storage.js";
import { sendPasswordResetEmail } from "./email.js";
import { allowAttempt, clearAttempts, withinLimit } from "./throttle.js";
import { activeMember, describeStaff } from "./team.js";
import { beginTwoFactor, confirmTwoFactor, endTwoFactor, twoFactorState, spendTwoFactorCode } from "./two-factor.js";
import { User as SelectUser } from "../shared/schema.js";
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

/** Strip the password hash and document location before sending user data to any client */
export function sanitizeUser<T extends Partial<SelectUser>>(user: T): Omit<T, "password" | "kycDocumentUrl"> {
  const { password, kycDocumentUrl, ...safe } = user;
  return safe;
}

/** What a person's own browser is told about them. Staff get the manager's screens, and what they can do there. */
async function ownAccount(user: SelectUser) {
  const safe = sanitizeUser(user);
  return user.role === "portfolio_staff" ? { ...safe, role: "property_manager" as const, team: await describeStaff(user.id) } : safe;
}

/**
 * Create an account on someone else's behalf (invited landlord or
 * maintenance staff) with a random temporary password. The plaintext is
 * returned once, to be emailed or shared by the inviter.
 */
export async function createInvitedAccount(
  role: "landlord" | "maintenance_staff" | "portfolio_staff",
  name: string,
  email: string,
  invitedBy: string,
  phone: string | null = null,
): Promise<{ user: SelectUser; temporaryPassword: string }> {
  const temporaryPassword = randomBytes(8).toString("hex");
  const user = await storage.createUser({
    name,
    email,
    phone,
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

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const RESET_TOKEN_TTL_MS = 60 * 60 * 1000;
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** Compared against when no account matches, so response time doesn't reveal which emails exist. */
const dummyHash = hashPassword(randomBytes(16).toString("hex"));

/** "Keep me signed in". Signing out or a new password still ends it at once. */
const REMEMBER_MS = 30 * 24 * 60 * 60 * 1000;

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
      try {
        const user = await storage.getUserByEmail(email);
        const matches = await comparePasswords(password, user?.password ?? (await dummyHash));
        return done(null, user && matches ? user : false);
      } catch (error) {
        return done(error);
      }
    }),
  );

  passport.serializeUser((user, done) => done(null, user.id));
  passport.deserializeUser(async (id: string, done) => {
    try {
      const user = await storage.getUser(id);
      // Paused staff are signed out of everything at once.
      done(null, user && (user.role !== "portfolio_staff" || await activeMember(id)) ? user : false);
    } catch (error) {
      done(error);
    }
  });

  /** Answers for itself when the code is wrong. Limited per account, so it can't be guessed from many addresses. */
  const codeIsGood = async (res: Response, userId: string, code: string): Promise<boolean> => {
    if (!(await allowAttempt(res, { scope: "two-factor", subject: userId, max: 10, windowSeconds: 15 * MINUTE }))) return false;
    if (await spendTwoFactorCode(userId, code)) {
      await clearAttempts("two-factor", userId);
      return true;
    }
    res.status(400).json({ error: "That code isn't right, or it has been used. Wait for the next one and try again." });
    return false;
  };
  const passwordIsRight = async (res: Response, userId: string, password: unknown): Promise<boolean> => {
    if (!(await allowAttempt(res, { scope: "change-password", subject: userId, max: 10, windowSeconds: 15 * MINUTE }))) return false;
    const user = await storage.getUser(userId);
    if (user && typeof password === "string" && (await comparePasswords(password, user.password))) {
      await clearAttempts("change-password", userId);
      return true;
    }
    res.status(400).json({ error: "Your password is incorrect" });
    return false;
  };

  app.get("/api/two-factor", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      res.json(await twoFactorState(req.user.id));
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/two-factor/setup", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      if (!(await passwordIsRight(res, req.user.id, req.body?.password))) return;
      const started = await beginTwoFactor(req.user.id, req.user.email);
      if (!started) return res.status(409).json({ error: "Two-step sign-in is already on" });
      res.set("Cache-Control", "no-store").json(started);
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/two-factor/confirm", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      if (!(await allowAttempt(res, { scope: "two-factor", subject: req.user.id, max: 10, windowSeconds: 15 * MINUTE }))) return;
      const recoveryCodes = await confirmTwoFactor(req.user.id, String(req.body?.code ?? ""));
      if (!recoveryCodes) return res.status(400).json({ error: "That code isn't right. Check the app and try the newest code." });
      await clearAttempts("two-factor", req.user.id);
      // Anyone already signed in elsewhere got in without a code.
      await storage.destroyUserSessions(req.user.id, req.sessionID);
      res.set("Cache-Control", "no-store").json({ recoveryCodes });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/two-factor/off", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      if (!(await passwordIsRight(res, req.user.id, req.body?.password))) return;
      if (!(await codeIsGood(res, req.user.id, String(req.body?.code ?? "")))) return;
      await endTwoFactor(req.user.id);
      res.json({ on: false });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/register", async (req, res, next) => {
    try {
      // FIX (1): validate only allowed identity fields; never trust a client-supplied role.
      const parsed = publicRegisterSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues });
      }

      if (!(await allowAttempt(res, { scope: "register-ip", subject: String(req.ip), max: 20, windowSeconds: HOUR }))) return;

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

  app.post("/api/login", async (req, res, next) => {
    const email = typeof req.body?.email === "string" ? normalizeEmail(req.body.email) : "";
    const loginSubject = `${email}|${req.ip}`;
    try {
      // Per account+address, plus a high per-address cap: many Nigerian mobile
      // users share one public IP, so a low cap would lock out strangers.
      const allowed = await allowAttempt(
        res,
        { scope: "login", subject: loginSubject, max: 10, windowSeconds: 15 * MINUTE },
        { scope: "login-ip", subject: String(req.ip), max: 200, windowSeconds: 15 * MINUTE },
      );
      if (!allowed) return;
    } catch (error) {
      return next(error);
    }

    passport.authenticate("local", async (err: any, user: any, info: any) => {
      if (err) {
        return res.status(500).json({ error: "Login failed" });
      }

      if (!user) {
        return res.status(400).json({ error: "Invalid email or password" });
      }

      let account: unknown;
      try {
        if (user.role === "portfolio_staff" && !(await activeMember(user.id))) {
          return res.status(403).json({ error: "Your access has been paused. Ask your company." });
        }
        if ((await twoFactorState(user.id)).on) {
          const code = typeof req.body.code === "string" ? req.body.code.trim() : "";
          // The password was right, so say a code is needed. Nobody is signed in yet.
          if (!code) return res.status(200).json({ needsCode: true });
          if (!(await codeIsGood(res, user.id, code))) return;
        }
        account = await ownAccount(user);
      } catch (error) {
        return next(error);
      }

      req.login(user, (loginErr) => {
        if (loginErr) {
          return res.status(500).json({ error: "Login session failed" });
        }
        if (req.body.remember === true) req.session.cookie.maxAge = REMEMBER_MS;

        clearAttempts("login", loginSubject)
          .catch((error) => console.error("Could not clear login attempts:", error))
          .finally(() => res.status(200).json(account));
      });
    })(req, res, next);
  });

  app.post("/api/forgot-password", async (req, res, next) => {
    try {
      const parsed = z.object({ email: z.string().trim().email() }).safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Enter a valid email address" });
      if (!(await allowAttempt(res, { scope: "forgot-ip", subject: String(req.ip), max: 20, windowSeconds: HOUR }))) return;

      const email = normalizeEmail(parsed.data.email);
      const user = await storage.getUserByEmail(email);
      if (user && (await withinLimit({ scope: "forgot", subject: email, max: 3, windowSeconds: HOUR }))) {
        const token = randomBytes(32).toString("hex");
        await storage.createPasswordResetToken(user.id, hashToken(token), new Date(Date.now() + RESET_TOKEN_TTL_MS));
        await sendPasswordResetEmail({ to: user.email, name: user.name, token });
      }
      // Same answer either way, so this can't be used to discover accounts.
      res.json({ message: "If that email has an account, a reset link is on its way." });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/reset-password", async (req, res, next) => {
    try {
      const parsed = z
        .object({ token: z.string().regex(/^[0-9a-f]{64}$/), password: z.string().min(8) })
        .safeParse(req.body);
      if (!parsed.success) {
        const badPassword = parsed.error.issues.some((issue) => issue.path[0] === "password");
        return res.status(400).json({
          error: badPassword ? "Password must be at least 8 characters" : "This reset link is invalid or has expired",
        });
      }
      if (!(await allowAttempt(res, { scope: "reset-ip", subject: String(req.ip), max: 30, windowSeconds: HOUR }))) return;

      const user = await storage.resetPasswordWithToken(
        hashToken(parsed.data.token),
        await hashPassword(parsed.data.password),
      );
      if (!user) return res.status(400).json({ error: "This reset link is invalid or has expired" });

      await storage.destroyUserSessions(user.id);
      await clearAttempts("login", `${normalizeEmail(user.email)}|${req.ip}`);
      res.json({ message: "Password updated. You can now sign in." });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/logout", (req, res, next) => {
    req.logout((err) => {
      if (err) return next(err);
      res.sendStatus(200);
    });
  });

  app.get("/api/user", async (req, res, next) => {
    if (!req.isAuthenticated()) return res.sendStatus(401);
    try {
      res.json(await ownAccount(req.user as SelectUser));
    } catch (error) {
      next(error);
    }
  });

  app.patch("/api/user", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      const parsed = updateProfileSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.issues });

      const updates: Partial<SelectUser> = {};
      if (parsed.data.name !== undefined) updates.name = parsed.data.name;
      if ("phone" in parsed.data) updates.phone = parsed.data.phone ?? null;
      if (parsed.data.emailNotifications !== undefined) updates.emailNotifications = parsed.data.emailNotifications;
      if (parsed.data.smsNotifications !== undefined) updates.smsNotifications = parsed.data.smsNotifications;
      if (parsed.data.maintenanceAlerts !== undefined) updates.maintenanceAlerts = parsed.data.maintenanceAlerts;
      if (parsed.data.paymentReminders !== undefined) updates.paymentReminders = parsed.data.paymentReminders;

      const updated = await storage.updateUser(req.user.id, updates);
      res.json(await ownAccount(updated));
    } catch (error) {
      next(error);
    }
  });

  app.patch("/api/user/password", async (req, res, next) => {
    try {
      if (!req.isAuthenticated()) return res.sendStatus(401);
      const parsed = changePasswordSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.issues });

      if (!(await allowAttempt(res, { scope: "change-password", subject: req.user.id, max: 10, windowSeconds: 15 * MINUTE }))) return;

      const user = await storage.getUser(req.user.id);
      if (!user || !(await comparePasswords(parsed.data.currentPassword, user.password))) {
        return res.status(400).json({ error: "Current password is incorrect" });
      }

      await storage.updateUser(user.id, { password: await hashPassword(parsed.data.newPassword) });
      await clearAttempts("change-password", user.id);
      // Sign out everywhere else, in case the old password was known to someone.
      await storage.destroyUserSessions(user.id, req.sessionID);
      res.sendStatus(200);
    } catch (error) {
      next(error);
    }
  });
}
