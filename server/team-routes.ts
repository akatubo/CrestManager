import type { Express, RequestHandler } from "express";
import { z } from "zod";
import { db } from "./db.js";
import { storage } from "./storage.js";
import { createInvitedAccount, sanitizeUser } from "./auth.js";
import { sendInviteEmail } from "./email.js";
import { FinanceError } from "./finance.js";
import { handle } from "./finance-routes.js";
import { getChecks } from "./checks.js";
import { contactsFor } from "./contacts.js";
import { manages } from "./team-context.js";
import * as team from "./team.js";
import { nonNegativeMoneySchema } from "../shared/schema.js";
import { PERMISSION_KEYS, REPORT_KEYS, REPORT_LEVELS, TEAM_ROLES, type Permissions, type ReportLevel, type Reports, type TeamRole } from "../shared/team.js";

const role = z.enum(Object.keys(TEAM_ROLES) as [TeamRole, ...TeamRole[]]);
const level = z.enum(Object.keys(REPORT_LEVELS) as [ReportLevel, ...ReportLevel[]]);
const permissions = z.strictObject(Object.fromEntries(PERMISSION_KEYS.map((key) => [key, z.boolean()]))) as unknown as z.ZodType<Permissions>;
const reports = z.strictObject(Object.fromEntries(REPORT_KEYS.map((key) => [key, level]))) as unknown as z.ZodType<Reports>;
const ids = z.array(z.string().min(1).max(100)).max(2000);
const portfolio = z.object({ name: z.string().trim().min(1, "Give the portfolio a name").max(100), propertyIds: ids });

/** The company's own account, or staff acting for it: the gate has already decided which staff. */
const company: RequestHandler = (req, res, next) => {
  if (!req.isAuthenticated()) return res.sendStatus(401);
  if (req.user.role !== "property_manager") return res.sendStatus(403);
  next();
};
/** For the activity log. */
const nameOf = async (id: string) => (await storage.getUser(id))?.name;
const signedIn: RequestHandler = (req, res, next) => (req.isAuthenticated() ? next() : res.sendStatus(401));

export function registerTeamRoutes(app: Express) {
  app.get("/api/team", company, handle((_req, user) => team.getTeam(user.id)));
  app.post("/api/team/members", company, handle(async (req, user) => {
    const input = z.object({ name: z.string().trim().min(1, "Enter a name").max(200), email: z.string().trim().email("Enter a valid email"), role, confirmLimit: nonNegativeMoneySchema.default("0") }).parse(req.body);
    if (await storage.getUserByEmail(input.email)) throw new FinanceError(409, "That email already has a CrestManager account. Use a different one for this person.");
    const { user: added, temporaryPassword } = await createInvitedAccount("portfolio_staff", input.name, input.email, user.id);
    await db.transaction((tx) => team.addMember(tx, user.id, added.id, input.role, input.confirmLimit));
    const { sent } = await sendInviteEmail({ to: added.email, name: added.name, role: input.role, temporaryPassword, invitedByName: user.name });
    return { user: sanitizeUser(added), temporaryPassword, inviteEmailSent: sent };
  }, 201));
  app.patch("/api/team/members/:id", company, handle(async (req, user) => {
    const input = z.object({ role, permissions, reports, confirmLimit: nonNegativeMoneySchema, status: z.enum(["active", "suspended"]) }).partial().parse(req.body);
    if (!Object.keys(input).length) throw new FinanceError(400, "Nothing to change");
    const member = await team.changeMember(user.id, req.params.id, input);
    if (input.status === "suspended") await storage.destroyUserSessions(member.userId);
    return { ...member, about: await nameOf(member.userId) };
  }));
  app.put("/api/team/members/:id/assignments", company, handle(async (req, user) => {
    await team.setAssignments(user.id, req.params.id, z.object({ portfolioIds: ids, propertyIds: ids }).parse(req.body));
    return { ok: true, about: await nameOf(req.params.id) };
  }));
  app.post("/api/team/assignments", company, handle(async (req, user) => {
    const input = z.object({ userId: z.string().min(1), propertyId: z.string().min(1), assigned: z.boolean() }).parse(req.body);
    await team.assignProperty(user.id, input.userId, input.propertyId, input.assigned);
    return { ok: true, about: await nameOf(input.userId) };
  }));
  app.put("/api/team/properties/:id/lead", company, handle(async (req, user) => {
    const { userId } = z.object({ userId: z.string().min(1).nullable() }).parse(req.body);
    await team.setLead(user.id, req.params.id, userId);
    return { ok: true, about: userId ? await nameOf(userId) : "The company" };
  }));
  app.post("/api/team/portfolios", company, handle((req, user) => team.savePortfolio(user.id, portfolio.parse(req.body)), 201));
  app.put("/api/team/portfolios/:id", company, handle((req, user) => team.savePortfolio(user.id, portfolio.parse(req.body), req.params.id)));
  app.delete("/api/team/portfolios/:id", company, handle((req, user) => team.removePortfolio(user.id, req.params.id)));
  app.patch("/api/team/settings", company, handle(async (req, user) => {
    await team.setCopyAlerts(user.id, z.object({ copyAlerts: z.boolean() }).parse(req.body).copyAlerts);
    return { ok: true };
  }));
  app.post("/api/team/handover", company, handle(async (req, user) => {
    const { fromId, toId } = z.object({ fromId: z.string().min(1), toId: z.string().min(1) }).parse(req.body);
    return { ...await team.handOver(user.id, fromId, toId), about: `${await nameOf(fromId)} to ${await nameOf(toId)}` };
  }));
  app.get("/api/team/workload", company, handle((_req, user) => team.getWorkload(user.id)));
  app.get("/api/team/activity", company, handle((req, user) => team.getActivity(user.id, z.object({
    before: z.coerce.number().int().positive().optional(), actorId: z.string().min(1).optional(), propertyId: z.string().min(1).optional(),
  }).parse(req.query))));

  app.get("/api/checks", company, handle((_req, user) => getChecks(user.id)));
  app.get("/api/contacts", signedIn, handle((_req, user) => contactsFor(user)));

  /** Landlords are told who looks after their property. Messages still go to the company. */
  app.get("/api/properties/:id/contact", signedIn, handle(async (req, user) => {
    const property = await storage.getProperty(req.params.id);
    if (!property || (property.ownerId !== user.id && !manages(user.id, property))) throw new FinanceError(404, "Property not found");
    return { name: property.managerId ? (await team.leadOf(property.id))?.name ?? null : null };
  }));

  /** How the company reaches a property's landlord. Never shown to tenants. */
  app.get("/api/properties/:id/owner", company, handle(async (req, user) => {
    const property = await storage.getProperty(req.params.id);
    const owner = property && manages(user.id, property) ? await storage.getUser(property.ownerId) : undefined;
    if (!owner) throw new FinanceError(404, "Property not found");
    return { id: owner.id, name: owner.name, email: owner.email, phone: owner.phone };
  }));
}
