import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { db, pool } from "../../server/db";
import { hashPassword } from "../../server/auth";
import { createApp } from "../../server/index";
import { addMonths, buildSchedule, lagosDate, percentOf, toKobo, fromKobo } from "../../shared/rent";
import { leases, ledgerEntries, maintenanceRequests, properties, propertyStaffAssignments, units, users, type User } from "../../shared/schema";

vi.mock("../../server/mailer", () => ({ isEmailConfigured: () => true, deliverEmail: vi.fn().mockResolvedValue(undefined) }));

const PASSWORD = "integration-password";
let app: Awaited<ReturnType<typeof createApp>>["app"];
let hash = "";
type Client = Awaited<ReturnType<typeof signIn>>;
let manager: Client, landlord: Client, tenant: Client, staff: Client, outsider: Client, stranger: Client;

async function signIn(id: string) {
  const client = request.agent(app);
  await client.post("/api/login").send({ email: `${id}@finance.invalid`, password: PASSWORD }).expect(200);
  return client;
}

const today = lagosDate();
const yearStart = `${today.slice(0, 4)}-01-01`, yearEnd = `${today.slice(0, 4)}-12-31`;
const terms = { counterpartyId: "landlord", startDate: "2020-01-01", defaultCollector: "manager", tenancyFeePercent: "10" };

async function agree(over: Record<string, unknown> = {}) {
  const { body } = await manager.post("/api/agreements").send({ ...terms, ...over }).expect(201);
  await landlord.post(`/api/agreements/${body.id}/decision`).send({ confirm: true }).expect(200);
  return body.id as string;
}
async function lease(over: Record<string, unknown> = {}) {
  const { body } = await manager.post("/api/leases").send({
    propertyId: "p", unitId: "u", tenantId: "tenant", startDate: yearStart, endDate: yearEnd,
    rentAmount: "1000000", rentFrequency: "annual", status: "active", ...over,
  }).expect(201);
  const { body: schedule } = await manager.get("/api/rent-schedule").expect(200);
  return { lease: body, schedule: schedule.filter((row: any) => row.leaseId === body.id) };
}
const pay = (client: Client, instalmentId: string, amount: string, status = "completed") =>
  client.post("/api/payments").send({ instalmentId, amount, status, paymentMethod: "bank_transfer", reference: "R" });
const owes = async (client = manager) => (await client.get("/api/balances").expect(200)).body[0].managerOwes;

beforeAll(async () => {
  hash = await hashPassword(PASSWORD);
  ({ app } = await createApp());
});
beforeEach(async () => {
  await pool.query("TRUNCATE TABLE auth_throttle, session, users CASCADE");
  const person = (id: string, role: User["role"]) => ({ id, name: id, email: `${id}@finance.invalid`, role, password: hash, kycStatus: "approved" as const, invitedBy: role === "tenant" ? "manager" : null });
  await db.insert(users).values([
    person("landlord", "landlord"), person("stranger", "landlord"), person("manager", "property_manager"),
    person("outsider", "property_manager"), person("tenant", "tenant"), person("staff", "maintenance_staff"),
  ]);
  await db.insert(properties).values([
    { id: "p", name: "P", address: "A", region: "Lagos", ownerId: "landlord", managerId: "manager" },
    { id: "s", name: "S", address: "A", region: "Lagos", ownerId: "landlord", managerId: "manager", propertyType: "shortlet_apartment" },
    { id: "x", name: "X", address: "A", region: "Lagos", ownerId: "stranger", managerId: "outsider" },
  ]);
  await db.insert(units).values([
    { id: "u", propertyId: "p", unitNumber: "1", type: "apartment", rentAmount: "1000000" },
    { id: "u2", propertyId: "p", unitNumber: "2", type: "apartment", rentAmount: "1000" },
    { id: "xu", propertyId: "x", unitNumber: "1", type: "apartment", rentAmount: "1000" },
  ]);
  await db.insert(propertyStaffAssignments).values({ propertyId: "p", staffId: "staff" });
  [manager, landlord, tenant, staff, outsider, stranger] = await Promise.all(["manager", "landlord", "tenant", "staff", "outsider", "stranger"].map(signIn));
});
afterAll(() => pool.end());

describe("rent arithmetic", () => {
  it("keeps kobo exact and month ends sensible", () => {
    expect(fromKobo(toKobo("999999999999.99"))).toBe("999999999999.99");
    expect(fromKobo(percentOf(toKobo("999999999999.99"), "7.25"))).toBe("72500000000.00");
    expect(fromKobo(percentOf(toKobo("0.10"), "5"))).toBe("0.01");
    expect(addMonths("2024-01-31", 1)).toBe("2024-02-29");
    expect(addMonths("2025-11-30", 3)).toBe("2026-02-28");
  });
  it("covers the lease without gaps and charges a short last period by the day", () => {
    const annual = buildSchedule({ frequency: "annual", start: "2026-01-01", end: "2027-12-31", amount: "1200" });
    expect(annual).toEqual([
      { dueDate: "2026-01-01", periodEnd: "2026-12-31", amount: "1200.00" },
      { dueDate: "2027-01-01", periodEnd: "2027-12-31", amount: "1200.00" },
    ]);
    const quarters = buildSchedule({ frequency: "quarterly", start: "2026-01-31", end: "2026-07-31", amount: "900" });
    expect(quarters.map((row) => row.dueDate)).toEqual(["2026-01-31", "2026-04-30", "2026-07-31"]);
    expect(quarters[2].amount).toBe("9.78"); // 1 of 92 days
  });
});

describe("agreements", () => {
  it("take effect only when the other side confirms", async () => {
    const { body } = await manager.post("/api/agreements").send(terms).expect(201);
    await manager.post(`/api/agreements/${body.id}/decision`).send({ confirm: true }).expect(403);
    await outsider.post(`/api/agreements/${body.id}/decision`).send({ confirm: true }).expect(404);
    await manager.post("/api/agreements").send(terms).expect(409);
    await landlord.post(`/api/agreements/${body.id}/decision`).send({ confirm: true }).expect(200);
    await landlord.post(`/api/agreements/${body.id}/decision`).send({ confirm: false }).expect(409);
    const [row] = (await landlord.get("/api/agreements").expect(200)).body;
    expect(row).toMatchObject({ inForce: true, tenancyFeePercent: "10.00", shortletFeePercent: "5.00" });
  });
  it("reject strangers, other people's properties and impossible fees", async () => {
    await manager.post("/api/agreements").send({ ...terms, counterpartyId: "stranger" }).expect(400);
    await manager.post("/api/agreements").send({ ...terms, collectors: [{ propertyId: "x", collector: "manager" }] }).expect(400);
    await manager.post("/api/agreements").send({ ...terms, tenancyFeePercent: "101" }).expect(400);
    await tenant.get("/api/agreements").expect(403);
  });
});

describe("who owes whom", () => {
  it("matches the worked example when the manager collects", async () => {
    await agree();
    const { schedule } = await lease();
    await pay(manager, schedule[0].instalmentId, "1000000").expect(201);
    const { body: expense } = await manager.post("/api/expenses").send({ propertyId: "p", category: "maintenance", description: "Roof", amount: "50000", expenseDate: today }).expect(201);
    expect(await owes()).toBe("900000.00"); // not approved yet
    await landlord.post(`/api/expenses/${expense.id}/decision`).send({ approve: true }).expect(200);
    expect(await owes()).toBe("850000.00");
    expect(await owes(landlord)).toBe("850000.00");
  });

  it("matches the worked example when the landlord collects", async () => {
    await agree({ collectors: [{ propertyId: "p", collector: "landlord" }] });
    const { schedule } = await lease();
    await pay(manager, schedule[0].instalmentId, "1000000").expect(201);
    const { body: expense } = await manager.post("/api/expenses").send({ propertyId: "p", category: "maintenance", description: "Roof", amount: "50000", expenseDate: today }).expect(201);
    await landlord.post(`/api/expenses/${expense.id}/decision`).send({ approve: true }).expect(200);
    expect(await owes()).toBe("-150000.00");
  });

  it("lets a unit differ from its property, and keeps a lease on its original terms", async () => {
    await agree({ collectors: [{ propertyId: "p", collector: "landlord" }, { propertyId: "p", unitId: "u", collector: "manager" }] });
    const { schedule } = await lease({ rentFrequency: "biannual" });
    await agree({ tenancyFeePercent: "50" });
    await pay(manager, schedule[0].instalmentId, "1000000").expect(201);
    expect(await owes()).toBe("900000.00");
  });

  it("records rent without inventing a debt when nothing has been agreed", async () => {
    const { schedule } = await lease();
    await pay(manager, schedule[0].instalmentId, "1000000").expect(201);
    expect((await manager.get("/api/balances")).body[0]).toMatchObject({ managerOwes: "0.00", unassigned: "1000000.00" });
  });

  it("counts a settlement once the receiver confirms it", async () => {
    await agree();
    const { schedule } = await lease();
    await pay(manager, schedule[0].instalmentId, "1000000").expect(201);
    const sent = { counterpartyId: "landlord", paidBy: "manager", amount: "900000", paidOn: today };
    const { body } = await manager.post("/api/settlements").send(sent).expect(201);
    expect(body.status).toBe("pending");
    expect(await owes()).toBe("900000.00");
    await manager.post(`/api/settlements/${body.id}/decision`).send({ confirm: true }).expect(403);
    await outsider.post(`/api/settlements/${body.id}/decision`).send({ confirm: true }).expect(404);
    const answers = await Promise.all([1, 2].map(() => landlord.post(`/api/settlements/${body.id}/decision`).send({ confirm: true })));
    expect(answers.map((res) => res.status).sort()).toEqual([200, 409]);
    expect(await owes()).toBe("0.00");
    const received = await landlord.post("/api/settlements").send({ ...sent, counterpartyId: "manager", amount: "1.50" }).expect(201);
    expect(received.body.status).toBe("confirmed");
    expect(await owes()).toBe("-1.50");
  });
});

describe("rent payments", () => {
  it("can be made in parts but never beyond the instalment", async () => {
    await agree({ tenancyFeeFixed: "1000" });
    const { schedule } = await lease();
    const id = schedule[0].instalmentId;
    await pay(tenant, id, "400000", "completed").expect(201).expect((res) => expect(res.body.status).toBe("pending"));
    await pay(manager, id, "600001").expect(409);
    await pay(manager, id, "1e3").expect(400);
    const race = await Promise.all([1, 2].map(() => pay(manager, id, "600000")));
    expect(race.map((res) => res.status).sort()).toEqual([201, 409]);
    const { body: list } = await manager.get("/api/payments");
    await manager.patch(`/api/payments/${list.find((row: any) => row.status === "pending").id}`).send({ status: "completed" }).expect(200);
    expect(await owes()).toBe("899000.00"); // the fixed fee is charged once
    const { body: rows } = await tenant.get("/api/rent-schedule").expect(200);
    expect(rows[0]).toMatchObject({ status: "paid", paid: "1000000.00", remaining: "0.00" });
  });

  it("can be reversed, undoing the fee and leaving a trail", async () => {
    await agree({ tenancyFeeFixed: "1000" });
    const { schedule } = await lease();
    const first = await pay(manager, schedule[0].instalmentId, "400000").expect(201);
    const second = await pay(manager, schedule[0].instalmentId, "600000").expect(201);
    await outsider.post(`/api/payments/${first.body.id}/reverse`).send({ reason: "Bounced" }).expect(404);
    await manager.post(`/api/payments/${first.body.id}/reverse`).send({}).expect(400);
    await manager.post(`/api/payments/${first.body.id}/reverse`).send({ reason: "Bounced" }).expect(200);
    await manager.post(`/api/payments/${first.body.id}/reverse`).send({ reason: "Bounced" }).expect(409);
    expect(await owes()).toBe("539000.00"); // 600,000 less 10% and the fixed fee
    await landlord.post(`/api/payments/${second.body.id}/reverse`).send({ reason: "Wrong tenant" }).expect(200);
    expect(await owes()).toBe("0.00");
    expect((await manager.get("/api/rent-schedule")).body[0].remaining).toBe("1000000.00");
    await pay(manager, schedule[0].instalmentId, "1000000").expect(201);
    expect(await owes()).toBe("899000.00");
  });

  it("belong to the tenant on the lease", async () => {
    const { schedule } = await lease();
    await db.insert(users).values({ id: "other", name: "other", email: "other@finance.invalid", role: "tenant", password: hash, kycStatus: "approved" });
    await pay(await signIn("other"), schedule[0].instalmentId, "1").expect(403);
    await pay(outsider, schedule[0].instalmentId, "1").expect(403);
    await outsider.get("/api/rent-schedule").expect(200).expect([]);
    await staff.get("/api/rent-schedule").expect(403);
  });

  it("count yearly rent in the month it is due, not every month", async () => {
    await lease({ startDate: "2026-02-01", endDate: "2027-01-31" });
    const month = async (period: string) => (await landlord.get(`/api/financial-summary?period=${period}`).expect(200)).body;
    expect((await month("2026-02")).totals.expectedRent).toBe(1000000);
    expect(await month("2026-03")).toMatchObject({ totals: { expectedRent: 0 }, occupancy: { occupiedUnits: 1 } });
  });

  it("show late rent as outstanding until paid, and as collected in the month received", async () => {
    const { schedule } = await lease({ startDate: addMonths(today, -2), endDate: addMonths(today, 10) });
    const totals = async () => (await landlord.get("/api/financial-summary").expect(200)).body;
    expect((await totals()).totals).toMatchObject({ expectedRent: 0, collectedRent: 0, outstandingBalance: 1000000 });
    const paid = await pay(manager, schedule[0].instalmentId, "400000").expect(201);
    expect(await totals()).toMatchObject({
      totals: { collectedRent: 400000, outstandingBalance: 600000, netOperatingIncome: 400000 }, previousTotals: { collectedRent: 0, outstandingBalance: 1000000 },
    });
    await manager.post(`/api/payments/${paid.body.id}/reverse`).send({ reason: "Bounced" }).expect(200);
    expect((await totals()).totals).toMatchObject({ collectedRent: 0, outstandingBalance: 1000000 });
  });

  it("stop at the end of a terminated lease, and arrears can still be paid", async () => {
    const { lease: row, schedule } = await lease({ startDate: addMonths(today, -4), endDate: addMonths(today, 8), rentFrequency: "quarterly", rentAmount: "300" });
    await manager.patch(`/api/leases/${row.id}`).send({ rentAmount: "1" }).expect(409);
    await manager.patch(`/api/leases/${row.id}`).send({ status: "terminated" }).expect(200);
    const { body: after } = await manager.get("/api/rent-schedule");
    expect(after.slice(0, 3).map((item: any) => item.status)).toEqual(["overdue", "overdue", "cancelled"]);
    await pay(manager, schedule[0].instalmentId, "300").expect(201);
    await pay(manager, schedule[2].instalmentId, "300").expect(400);
  });

  it("follow custom instalments, and need valid dates", async () => {
    const custom = { rentFrequency: "custom", instalments: [{ dueDate: yearStart, amount: "700000" }, { dueDate: yearEnd, amount: "500000.50" }] };
    const { lease: row, schedule } = await lease(custom);
    expect(row.rentAmount).toBe("1200000.50");
    expect(schedule.map((item: any) => item.amount)).toEqual(["700000.00", "500000.50"]);
    const bad = { propertyId: "p", unitId: "u2", tenantId: "tenant", startDate: yearStart, rentAmount: "1", rentFrequency: "annual" };
    await manager.post("/api/leases").send(bad).expect(400);
    await manager.post("/api/leases").send({ ...bad, ...custom, endDate: yearEnd, instalments: [{ dueDate: "2001-01-01", amount: "1" }] }).expect(400);
  });
});

describe("landlord approval", () => {
  const cost = { propertyId: "p", category: "maintenance", description: "Pump", amount: "20000", expenseDate: today };
  it("is needed for every manager expense and can't be self-granted", async () => {
    const { body } = await manager.post("/api/expenses").send({ ...cost, status: "approved", approvedBy: "landlord" }).expect(201);
    expect(body).toMatchObject({ status: "pending", approvedBy: null });
    await manager.post(`/api/expenses/${body.id}/decision`).send({ approve: true }).expect(403);
    await stranger.post(`/api/expenses/${body.id}/decision`).send({ approve: true }).expect(404);
    await manager.patch(`/api/expenses/${body.id}`).send({ status: "approved" });
    expect((await landlord.get("/api/financial-summary")).body.totals.maintenanceCosts).toBe(0);
    await landlord.post(`/api/expenses/${body.id}/decision`).send({ approve: true }).expect(200);
    expect((await landlord.get("/api/financial-summary")).body.totals.maintenanceCosts).toBe(20000);
    await manager.patch(`/api/expenses/${body.id}`).send({ amount: "90000" }).expect(409);
    expect(await owes()).toBe("-20000.00");
    await landlord.post(`/api/expenses/${body.id}/void`).send({ reason: "Changed my mind" }).expect(403);
    await manager.post(`/api/expenses/${body.id}/void`).send({ reason: "Refunded" }).expect(200);
    expect(await owes()).toBe("0.00");
  });

  it("blocks repairs from starting until the cost is agreed", async () => {
    await db.insert(maintenanceRequests).values({ id: "job", unitId: "u", propertyId: "p", requestedBy: "manager", assignedTo: "staff", title: "Pump", description: "Broken", category: "plumbing" });
    await manager.patch("/api/maintenance/job").send({ estimatedCost: "20000", approvedCost: "20000" }).expect(200);
    await staff.patch("/api/maintenance/job").send({ status: "in_progress" }).expect(409);
    await manager.post("/api/maintenance/job/approve-cost").send({ amount: "20000" }).expect(403);
    await landlord.post("/api/maintenance/job/approve-cost").send({ amount: "10000" }).expect(409);
    await landlord.post("/api/maintenance/job/approve-cost").send({ amount: "20000" }).expect(200);
    await manager.patch("/api/maintenance/job").send({ estimatedCost: "30000" }).expect(200);
    await staff.patch("/api/maintenance/job").send({ status: "in_progress" }).expect(409);
    await landlord.post("/api/maintenance/job/approve-cost").send({ amount: "30000" }).expect(200);
    await staff.patch("/api/maintenance/job").send({ status: "in_progress" }).expect(200);
  });
});

describe("statements and invoices", () => {
  it("add up, and are private to the two people involved", async () => {
    await agree();
    const { schedule } = await lease();
    await pay(manager, schedule[0].instalmentId, "1000000").expect(201);
    const range = `from=${yearStart}&to=${yearEnd}`;
    const { body } = await landlord.get(`/api/statement?${range}`).expect(200);
    expect(body).toMatchObject({ opening: "0", closing: "900000.00", totals: { income: "1000000.00", heldByManager: "1000000.00", fees: "100000.00" } });
    expect(body.byProperty).toEqual([{ propertyId: "p", propertyName: "P", income: "1000000.00", fees: "100000.00", expenses: "0.00", net: "900000.00" }]);
    await manager.get(`/api/statement?${range}`).expect(400);
    await outsider.get(`/api/statement?counterpartyId=landlord&${range}`).expect(404);
    await tenant.get(`/api/statement?${range}`).expect(403);
    const next = addMonths(yearStart, 12);
    expect((await manager.get(`/api/statement?counterpartyId=landlord&from=${next}&to=${next}`)).body).toMatchObject({ opening: "900000.00", closing: "900000.00", lines: [] });
  });

  it("bill each fee once", async () => {
    await agree();
    const { schedule } = await lease();
    await pay(manager, schedule[0].instalmentId, "1000000").expect(201);
    await landlord.post("/api/fee-invoices").send({ landlordId: "landlord" }).expect(403);
    const issued = await Promise.all([1, 2].map(() => manager.post("/api/fee-invoices").send({ landlordId: "landlord" })));
    expect(issued.map((res) => res.status).sort()).toEqual([201, 400]);
    const invoice = issued.find((res) => res.status === 201)!.body;
    expect(invoice.total).toBe("100000.00");
    expect((await landlord.get(`/api/fee-invoices/${invoice.id}`).expect(200)).body.items).toHaveLength(1);
    await outsider.get(`/api/fee-invoices/${invoice.id}`).expect(404);
    expect(await owes()).toBe("900000.00");
  });

  it("rest on entries that cannot be altered", async () => {
    const { schedule } = await lease();
    await pay(manager, schedule[0].instalmentId, "1000000").expect(201);
    await expect(pool.query("UPDATE ledger_entries SET amount = 1")).rejects.toThrow(/cannot be changed/);
    await expect(db.delete(ledgerEntries)).rejects.toThrow();
  });
});

describe("rental types", () => {
  it("come from the property, can differ by unit, and keep leases to tenancy units", async () => {
    const add = (over = {}) => manager.post("/api/properties/s/units").send({ unitNumber: "9", type: "apartment", rentAmount: "50000", ...over }).expect(201);
    expect((await add()).body.rentalType).toBe("shortlet");
    const { body: flat } = await add({ rentalType: "tenancy" });
    const { body: shortlet } = await add();
    const input = { propertyId: "s", tenantId: "tenant", startDate: yearStart, rentAmount: "1", status: "active" };
    await manager.post("/api/leases").send({ ...input, unitId: shortlet.id }).expect(409);
    await manager.post("/api/leases").send({ ...input, unitId: flat.id }).expect(201);
    await manager.patch(`/api/units/${flat.id}`).send({ rentalType: "hotel" }).expect(409);
    await manager.patch(`/api/units/${shortlet.id}`).send({ rentalType: "tenancy" }).expect(200);
  });
  it("accept a new tenant with yearly rent above ₦100 million", async () => {
    await manager.post("/api/leases").send({ tenantId: "tenant", propertyId: "p", unitId: "u", status: "active", startDate: yearStart, endDate: yearEnd, rentAmount: "250000000", rentFrequency: "annual" }).expect(201);
    expect((await landlord.get("/api/rent-schedule")).body[0]).toMatchObject({ amount: "250000000.00", dueDate: yearStart });
    await db.select().from(leases).where(eq(leases.unitId, "u"));
  });
});

describe("upgrading an existing database", () => {
  it("copies history into the ledger once, without creating debts", async () => {
    const client = await pool.connect();
    const name = `upgrade_${Date.now()}`;
    const run = (file: string) => client.query(readFileSync(path.join(process.cwd(), "migrations", file), "utf8"));
    const { rows: [{ search_path: original }] } = await client.query("SHOW search_path");
    try {
      await client.query(`CREATE SCHEMA ${name}; SET search_path = ${name}`);
      const files = readdirSync(path.join(process.cwd(), "migrations")).filter((file) => /^\d{4}_.+\.sql$/.test(file)).sort();
      for (const file of files.filter((file) => file < "0007")) await run(file);
      await client.query(`
        INSERT INTO users (id, name, email, role, password) VALUES ('l','L','l@x','landlord','x'), ('m','M','m@x','property_manager','x'), ('t','T','t@x','tenant','x');
        INSERT INTO properties (id, name, address, region, owner_id, manager_id, property_type) VALUES ('p','P','A','R','l','m','shortlet_apartment');
        INSERT INTO units (id, property_id, unit_number, type, rent_amount, current_tenant_id) VALUES ('u','p','1','room',10,'t'), ('v','p','2','room',10,NULL);
        INSERT INTO payments (id, tenant_id, unit_id, amount, paid_amount, payment_method, status, period) VALUES ('a','t','u',10,9.5,'cash','completed','2025-01'), ('b','t','u',10,NULL,'cash','pending','2025-02');
        INSERT INTO expenses (id, property_id, category, description, amount, expense_date) VALUES ('e','p','other','Old',3,'2025-01-31 23:30');`);
      await run("0007_rental_foundation.sql");
      await client.query("INSERT INTO expenses (id, property_id, category, description, amount, expense_date) VALUES ('new','p','other','New',7,NOW())");
      await run("0007_rental_foundation.sql");
      const { rows } = await client.query("SELECT kind, amount, manager_owes, entry_date::text FROM ledger_entries ORDER BY kind");
      expect(rows).toEqual([
        { kind: "expense", amount: "3.00", manager_owes: "0.00", entry_date: "2025-02-01" },
        { kind: "income", amount: "9.50", manager_owes: "0.00", entry_date: expect.any(String) },
      ]);
      expect((await client.query("SELECT id, status FROM expenses ORDER BY id")).rows).toEqual([{ id: "e", status: "approved" }, { id: "new", status: "pending" }]);
      expect((await client.query("SELECT id, rental_type FROM units ORDER BY id")).rows).toEqual([{ id: "u", rental_type: "tenancy" }, { id: "v", rental_type: "shortlet" }]);
    } finally {
      await client.query(`ROLLBACK; DROP SCHEMA IF EXISTS ${name} CASCADE; SELECT set_config('search_path', '${original.replace(/'/g, "''")}', false)`);
      client.release();
    }
  });
});
