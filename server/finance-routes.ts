import type { Express, RequestHandler } from "express";
import { z } from "zod";
import { storage } from "./storage.js";
import * as finance from "./finance.js";
import { calendarDateSchema, positiveMoneySchema, proposeAgreementSchema, recordSettlementSchema, type User } from "../shared/schema.js";

const reasonSchema = z.object({ reason: z.string().trim().min(3, "Give a short reason").max(500) });

/** Signed-in managers and landlords only. */
export const forOwnersAndManagers: RequestHandler = (req, res, next) => {
  if (!req.isAuthenticated()) return res.sendStatus(401);
  if (req.user.role !== "property_manager" && req.user.role !== "landlord") return res.sendStatus(403);
  next();
};

export const handle = (work: (req: Parameters<RequestHandler>[0], user: User) => Promise<unknown>, status = 200): RequestHandler =>
  async (req, res, next) => {
    try {
      res.status(status).json(await work(req, req.user as User));
    } catch (error) {
      if (error instanceof finance.FinanceError) return res.status(error.status).json({ error: error.message });
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.issues });
      next(error);
    }
  };

const notify = (userId: string, title: string, message: string, relatedId: string) =>
  storage.createNotification({ userId, type: "finance", title, message, relatedId, isRead: false });
const naira = (amount: string) => `₦${Number(amount).toLocaleString("en-NG")}`;

/** The property's own landlord, not just anyone with access to it. */
async function requireOwner(user: User, propertyId: string) {
  const property = await storage.getProperty(propertyId);
  if (!property || (property.ownerId !== user.id && property.managerId !== user.id)) throw new finance.FinanceError(404, "Not found");
  if (property.ownerId !== user.id) throw new finance.FinanceError(403, "Only the landlord can approve this");
  return property;
}

async function requireProperty(user: User, propertyId: string) {
  const property = await storage.getProperty(propertyId);
  if (!property || (property.ownerId !== user.id && property.managerId !== user.id)) throw new finance.FinanceError(404, "Not found");
  return property;
}

export function registerFinanceRoutes(app: Express) {
  const guard = forOwnersAndManagers;

  app.get("/api/counterparties", guard, handle((_req, user) => finance.getCounterparties(user)));

  app.get("/api/agreements", guard, handle((_req, user) => finance.listAgreements(user)));
  app.post("/api/agreements", guard, handle(async (req, user) => {
    const input = proposeAgreementSchema.parse(req.body);
    const agreement = await finance.proposeAgreement(user, input);
    await notify(input.counterpartyId, "Management terms to confirm", `${user.name} sent you management terms to review`, agreement.id);
    return agreement;
  }, 201));
  app.post("/api/agreements/:id/decision", guard, handle(async (req, user) => {
    const { confirm } = z.object({ confirm: z.boolean() }).parse(req.body);
    const agreement = await finance.decideAgreement(user, req.params.id, confirm);
    const other = agreement.landlordId === user.id ? agreement.managerId : agreement.landlordId;
    await notify(other, confirm ? "Management terms confirmed" : "Management terms declined", `${user.name} ${confirm ? "confirmed" : "declined"} the management terms`, agreement.id);
    return agreement;
  }));

  app.get("/api/rent-schedule", (req, res, next) => {
    if (!req.isAuthenticated()) return res.sendStatus(401);
    if (req.user.role === "maintenance_staff") return res.sendStatus(403);
    next();
  }, handle((_req, user) => finance.getRentSchedule(user)));

  app.post("/api/payments/:id/reverse", guard, handle(async (req, user) => {
    const { reason } = reasonSchema.parse(req.body);
    const payment = await storage.getPayment(req.params.id);
    const unit = payment && await storage.getUnit(payment.unitId);
    if (!payment || !unit) throw new finance.FinanceError(404, "Payment not found");
    const property = await requireProperty(user, unit.propertyId);
    const reversed = await finance.reverseRentPayment(payment.id, reason, user.id);
    const other = property.ownerId === user.id ? property.managerId : property.ownerId;
    for (const target of [other, payment.tenantId]) {
      if (target) await notify(target, "Rent payment reversed", `The ${naira(payment.paidAmount ?? payment.amount)} payment for ${payment.period} was reversed: ${reason}`, payment.id);
    }
    return reversed;
  }));

  app.post("/api/expenses/:id/decision", guard, handle(async (req, user) => {
    const { approve, reason } = z.object({ approve: z.boolean(), reason: z.string().trim().max(500).optional() }).parse(req.body);
    const expense = await storage.getExpense(req.params.id);
    if (!expense) throw new finance.FinanceError(404, "Expense not found");
    await requireOwner(user, expense.propertyId);
    const decided = await finance.decideExpense(expense.id, approve, reason, user.id);
    if (expense.createdBy) await notify(expense.createdBy, approve ? "Expense approved" : "Expense rejected", `${expense.description}, ${naira(expense.amount)}${reason ? `: ${reason}` : ""}`, expense.id);
    return decided;
  }));
  app.post("/api/expenses/:id/void", guard, handle(async (req, user) => {
    const { reason } = reasonSchema.parse(req.body);
    const expense = await storage.getExpense(req.params.id);
    if (!expense) throw new finance.FinanceError(404, "Expense not found");
    const property = await requireProperty(user, expense.propertyId);
    const voided = await finance.voidExpense(expense.id, reason, user);
    const other = property.ownerId === user.id ? property.managerId : property.ownerId;
    if (other) await notify(other, "Expense cancelled", `${expense.description}, ${naira(expense.amount)}: ${reason}`, expense.id);
    return voided;
  }));

  app.post("/api/maintenance/:id/approve-cost", guard, handle(async (req, user) => {
    const { amount } = z.object({ amount: positiveMoneySchema }).parse(req.body);
    const request = await storage.getMaintenanceRequest(req.params.id);
    if (!request) throw new finance.FinanceError(404, "Request not found");
    const property = await requireOwner(user, request.propertyId);
    const approved = await finance.approveRepairCost(request.id, amount, user.id);
    for (const target of [property.managerId, request.assignedTo]) {
      if (target) await notify(target, "Repair cost approved", `${request.title}: ${naira(amount)} approved`, request.id);
    }
    return approved;
  }));

  app.get("/api/balances", guard, handle((_req, user) => finance.getBalances(user)));
  app.get("/api/statement", guard, handle((req, user) => {
    const query = z.object({ counterpartyId: z.string().min(1).optional(), from: calendarDateSchema, to: calendarDateSchema }).parse(req.query);
    if (query.to < query.from) throw new finance.FinanceError(400, "The end date must be on or after the start date");
    return finance.getStatement(user, query.counterpartyId, query.from, query.to);
  }));

  app.get("/api/settlements", guard, handle((_req, user) => finance.listSettlements(user)));
  app.post("/api/settlements", guard, handle(async (req, user) => {
    const input = recordSettlementSchema.parse(req.body);
    const row = await finance.recordSettlement(user, input);
    await notify(input.counterpartyId, row.status === "pending" ? "Payment to confirm" : "Payment received",
      row.status === "pending" ? `${user.name} says they paid you ${naira(row.amount)}. Confirm it when it arrives.` : `${user.name} confirmed receiving ${naira(row.amount)}`, row.id);
    return row;
  }, 201));
  app.post("/api/settlements/:id/decision", guard, handle(async (req, user) => {
    const { confirm } = z.object({ confirm: z.boolean() }).parse(req.body);
    const row = await finance.decideSettlement(user, req.params.id, confirm);
    await notify(row.recordedBy, confirm ? "Payment confirmed" : "Payment not received", `${user.name} ${confirm ? "confirmed" : "did not receive"} your ${naira(row.amount)} payment`, row.id);
    return row;
  }));

  app.get("/api/fee-invoices", guard, handle((_req, user) => finance.listFeeInvoices(user)));
  app.get("/api/fee-invoices/:id", guard, handle((req, user) => finance.getFeeInvoice(user, req.params.id)));
  app.post("/api/fee-invoices", guard, handle(async (req, user) => {
    const { landlordId } = z.object({ landlordId: z.string().min(1) }).parse(req.body);
    const invoice = await finance.issueFeeInvoice(user, landlordId);
    await notify(landlordId, "Management fee invoice", `${user.name} issued a fee invoice for ${naira(invoice.total)}`, invoice.id);
    return invoice;
  }, 201));
}
