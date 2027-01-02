import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { db, pool } from "../../server/db";
import { hashPassword } from "../../server/auth";
import { createApp } from "../../server/index";
import { addDays, addMonths, lagosDate } from "../../shared/rent";
import { nextTerm, rentChange } from "../../shared/renewal";
import { leaseRenewals, leases, ledgerEntries, notifications, properties, rentInstalments, units, users, type User } from "../../shared/schema";

vi.mock("../../server/mailer", () => ({ isEmailConfigured: () => true, deliverEmail: vi.fn().mockResolvedValue(undefined) }));

const PASSWORD = "integration-password";
let app: Awaited<ReturnType<typeof createApp>>["app"], hash = "";
async function signIn(id: string) {
  const client = request.agent(app);
  await client.post("/api/login").send({ email: `${id}@renew.invalid`, password: PASSWORD }).expect(200);
  return client;
}
type Client = Awaited<ReturnType<typeof signIn>>;
let manager: Client, landlord: Client, tenant: Client, outsider: Client;

const today = lagosDate(), day = (n: number) => addDays(today, n), at = (date: string) => new Date(`${date}T00:00:00Z`);
/** A year's lease ending `left` days from now, with its rent scheduled. */
async function lease(left: number, over: Partial<typeof leases.$inferInsert> = {}) {
  const endDate = day(left), startDate = addDays(addMonths(endDate, -12), 1);
  await db.insert(leases).values({ id: "old", unitId: "u", tenantId: "tenant", propertyId: "p", status: "active", startDate: at(startDate), endDate: at(endDate), rentAmount: "1200000", rentFrequency: "annual", depositAmount: "100000", ...over });
  await db.insert(rentInstalments).values({ leaseId: "old", sequence: 1, dueDate: startDate, periodEnd: endDate, amount: "1200000" });
  await db.update(units).set({ status: "occupied", currentTenantId: "tenant", leaseStart: at(startDate), leaseEnd: at(endDate) }).where(eq(units.id, "u"));
  return { start: addDays(endDate, 1), end: addMonths(endDate, 12) };
}
const terms = (end: string, over: object = {}) => ({ endDate: end, rentAmount: "1500000", rentFrequency: "annual", depositAmount: "100000", extraTerms: "No pets.\n\nThe tenant services the generator.", ...over });
const propose = (body: object, client = manager, id = "old") => client.post(`/api/leases/${id}/renewals`).send(body);
const decide = (id: string, body: object = { approve: true }, client = landlord) => client.post(`/api/renewals/${id}/decision`).send(body);
const cancel = (id: string, client = landlord) => client.post(`/api/renewals/${id}/cancel`).send({ reason: "Changed plans" });
const sign = (id: string, name: string, client: Client, agree = true) => client.post(`/api/renewals/${id}/sign`).send({ name, agree });
const cron = () => request(app).get("/api/cron/rent-reminders").set("Authorization", "Bearer cron-secret").expect(200);
const sent = async () => (await db.select().from(notifications)).map((row) => `${row.userId}: ${row.title}`).sort();
const statuses = async () => Object.fromEntries((await db.select().from(leases)).map((row) => [row.id === "old" ? "old" : "new", row.status]));
async function approved(left = 40) {
  const { end } = await lease(left);
  const { body } = await propose(terms(end)).expect(201);
  await decide(body.id).expect(200);
  return body.id as string;
}

beforeAll(async () => {
  hash = await hashPassword(PASSWORD);
  process.env.CRON_SECRET = "cron-secret";
  ({ app } = await createApp());
});
beforeEach(async () => {
  await pool.query("TRUNCATE TABLE auth_throttle, session, rent_reminders, users CASCADE");
  const person = (id: string, name: string, role: User["role"]) => ({ id, name, email: `${id}@renew.invalid`, role, password: hash, kycStatus: "approved" as const });
  await db.insert(users).values([person("landlord", "Lara Ade", "landlord"), person("manager", "Mary Obi", "property_manager"), person("outsider", "Olu", "property_manager"), person("tenant", "Tobi  Bello", "tenant")]);
  await db.insert(properties).values({ id: "p", name: "Flats", address: "1 Palm Road", region: "Lagos", ownerId: "landlord", managerId: "manager" });
  await db.insert(units).values({ id: "u", propertyId: "p", unitNumber: "4", type: "apartment", rentAmount: "1200000" });
  [manager, landlord, tenant, outsider] = await Promise.all(["manager", "landlord", "tenant", "outsider"].map(signIn));
});
afterAll(() => pool.end());

it("works out the next term and the rent change", () => {
  expect(nextTerm("2026-01-01", "2026-12-31")).toEqual({ startDate: "2027-01-01", endDate: "2027-12-31" });
  expect(nextTerm("2026-03-15", "2026-09-14")).toEqual({ startDate: "2026-09-15", endDate: "2027-03-14" });
  expect(nextTerm("2027-03-01", "2028-02-29")).toEqual({ startDate: "2028-03-01", endDate: "2029-02-28" });
  expect(nextTerm("2026-01-01", "2026-01-10")).toEqual({ startDate: "2026-01-11", endDate: "2026-01-20" });
  const annual = (amount: string) => ({ amount, frequency: "annual" as const });
  expect(rentChange(annual("1200000"), annual("1500000"))).toBe("+₦300,000 (+25%)");
  expect(rentChange(annual("1200000"), annual("1100000"))).toBe("−₦100,000 (−8.3%)");
  expect(rentChange(annual("1200000"), { amount: "100000", frequency: "monthly" })).toBeNull();
});

describe("agreeing a renewal", () => {
  it("waits for the landlord, then becomes an upcoming lease with its own rent", async () => {
    const { start, end } = await lease(40);
    const { body } = await propose(terms(end)).expect(201);
    expect(body.status).toBe("pending");
    expect(await statuses()).toEqual({ old: "active" });
    await tenant.get(`/api/renewals/${body.id}`).expect(404);
    await decide(body.id, { approve: true }, manager).expect(403);
    await decide(body.id).expect(200);
    await decide(body.id).expect(409);
    expect(await statuses()).toEqual({ old: "active", new: "upcoming" });
    const [next] = await db.select().from(leases).where(eq(leases.status, "upcoming"));
    expect(next).toMatchObject({ renewalOfLeaseId: "old", rentAmount: "1500000.00", depositAmount: "100000.00" });
    const rows = (await tenant.get("/api/rent-schedule").expect(200)).body;
    expect(rows.map((row: any) => [row.dueDate, row.amount])).toContainEqual([start, "1500000.00"]);
    expect(await sent()).toEqual(["landlord: Lease renewal to approve", "manager: Lease renewal approved", "tenant: Your lease renewal is ready"]);
    const list = (await manager.get("/api/renewals").expect(200)).body;
    expect(list.leases).toHaveLength(1);
    expect(list.leases[0]).toMatchObject({ daysLeft: 40, renewal: { status: "approved", startDate: start, endDate: end } });
  });
  it("is approved at once when the landlord prepares it", async () => {
    const { end } = await lease(10);
    expect((await propose(terms(end), landlord).expect(201)).body.status).toBe("approved");
    expect(await sent()).toEqual(["manager: Lease renewed", "tenant: Your lease renewal is ready"]);
  });
  it("can be refused, and prepared again", async () => {
    const { end } = await lease(40);
    const { body } = await propose(terms(end)).expect(201);
    await propose(terms(end)).expect(409);
    await decide(body.id, { approve: false, reason: "Too low" }).expect(200);
    expect((await manager.get("/api/renewals").expect(200)).body.leases[0].renewal).toMatchObject({ status: "rejected", reason: "Too low" });
    await propose(terms(end)).expect(201);
  });
  it("allows only one at a time, however quickly it is sent", async () => {
    const { end } = await lease(40);
    const results = await Promise.all([1, 2, 3].map(() => propose(terms(end), landlord)));
    expect(results.map((row) => row.status).sort()).toEqual([201, 409, 409]);
    expect(await db.select().from(leases)).toHaveLength(2);
  });
  it("refuses bad terms, other people's leases and leases that can't be renewed", async () => {
    const { start, end } = await lease(40);
    for (const over of [{ endDate: start }, { endDate: day(-1) }, { rentAmount: "0" }, { rentFrequency: "weekly" }, { rentFrequency: "custom", instalments: [{ dueDate: day(1), amount: "5" }] }, { extraTerms: "x".repeat(5001) }]) await propose(terms(end, over)).expect(400);
    await propose(terms(end), outsider).expect(404);
    await propose(terms(end), tenant).expect(403);
    await outsider.get("/api/renewals").expect(200, { leases: [], history: [] });
    await tenant.get("/api/renewals").expect(403);
    await request(app).get("/api/renewals").expect(401);
    await db.update(leases).set({ endDate: null });
    await propose(terms(end)).expect(409);
    await db.update(leases).set({ endDate: at(day(40)), status: "terminated" });
    await propose(terms(end)).expect(409);
  });
  it("adds up custom instalments", async () => {
    const { start, end } = await lease(40);
    const { body } = await propose(terms(end, { rentFrequency: "custom", rentAmount: "1", instalments: [{ dueDate: start, amount: "900000" }, { dueDate: addMonths(start, 6), amount: "500000.50" }] }), landlord).expect(201);
    const detail = (await landlord.get(`/api/renewals/${body.id}`).expect(200)).body;
    expect(detail.renewal.rentAmount).toBe("1400000.50");
    expect(JSON.stringify(detail.document)).toContain("₦1,400,000.50");
  });
});

describe("before it starts", () => {
  it("keeps the current lease as it is until the renewal is cancelled", async () => {
    const id = await approved();
    await manager.patch("/api/leases/old").send({ status: "terminated" }).expect(409);
    await manager.post("/api/leases/old/not-renewing").send({ ending: true }).expect(409);
    const [next] = await db.select().from(leases).where(eq(leases.status, "upcoming"));
    await manager.patch(`/api/leases/${next.id}`).send({ status: "active" }).expect(409);
    await manager.patch("/api/leases/old").send({ status: "upcoming" }).expect(400);
    await cancel(id, manager).expect(403);
    await cancel(id).expect(200);
    await cancel(id).expect(409);
    await manager.patch(`/api/leases/${next.id}`).send({ status: "active" }).expect(409);
    expect((await tenant.get("/api/rent-schedule").expect(200)).body).toHaveLength(1);
    expect((await sent()).filter((row) => row.endsWith("cancelled"))).toEqual(["manager: Lease renewal cancelled", "tenant: Lease renewal cancelled"]);
    await manager.patch("/api/leases/old").send({ status: "terminated" }).expect(200);
  });
  it("takes rent early, and can't be cancelled while that stands", async () => {
    await manager.post("/api/agreements").send({ counterpartyId: "landlord", startDate: "2020-01-01", defaultCollector: "manager" }).expect(201)
      .then(({ body }) => landlord.post(`/api/agreements/${body.id}/decision`).send({ confirm: true }).expect(200));
    const id = await approved();
    const [next] = await db.select().from(leases).where(eq(leases.status, "upcoming"));
    expect(next.agreementId).toBeTruthy();
    const [instalment] = await db.select().from(rentInstalments).where(eq(rentInstalments.leaseId, next.id));
    const pay = (amount: string) => tenant.post("/api/payments").send({ instalmentId: instalment.id, amount, paymentMethod: "bank_transfer", reference: "T1" });
    const { body } = await pay("500000").expect(201);
    await cancel(id).expect(409);
    await manager.patch(`/api/payments/${body.id}`).send({ status: "completed" }).expect(200);
    expect((await db.select().from(ledgerEntries)).map((row) => row.amount).sort()).toEqual(["25000.00", "500000.00"]);
    await cancel(id).expect(409);
    await manager.post(`/api/payments/${body.id}/reverse`).send({ reason: "Cancelled" }).expect(200);
    await cancel(id).expect(200);
    expect((await pay("500000")).status).toBeGreaterThanOrEqual(400);
  });
});

describe("starting", () => {
  it("swaps the leases on the first day, once", async () => {
    const id = await approved(0);
    await cron();
    expect(await statuses()).toEqual({ old: "active", new: "upcoming" });
    const { startRenewals } = await import("../../server/renewals");
    await Promise.all([startRenewals(day(1)), startRenewals(day(1))]);
    expect(await statuses()).toEqual({ old: "expired", new: "active" });
    const [unit] = await db.select().from(units);
    expect(unit).toMatchObject({ status: "occupied", currentTenantId: "tenant" });
    expect(lagosDate(unit.leaseStart!)).toBe(day(1));
    await cancel(id).expect(409);
    const list = (await landlord.get("/api/renewals").expect(200)).body;
    expect(list.leases.map((row: any) => [row.startDate, row.renewal])).toEqual([[day(1), null]]);
    expect(list.history).toHaveLength(1);
    // The next renewal follows on from this one.
    const { body } = await propose(terms(addMonths(list.leases[0].endDate, 12)), landlord, list.leases[0].leaseId).expect(201);
    expect(body.status).toBe("approved");
  });
  it("starts straight away when the old lease has already ended, missing no days", async () => {
    const id = await approved(-20);
    expect(await statuses()).toEqual({ old: "expired", new: "active" });
    const rows = (await manager.get("/api/rent-schedule").expect(200)).body;
    expect(rows.find((row: any) => row.dueDate === day(-19))).toMatchObject({ status: "overdue", amount: "1500000.00" });
    expect((await manager.get(`/api/renewals/${id}`).expect(200)).body.renewal.status).toBe("started");
  });
});

describe("signing", () => {
  it("takes the landlord's and tenant's own names, once each", async () => {
    const { end } = await lease(40);
    const { body: { id } } = await propose(terms(end)).expect(201);
    await sign(id, "Lara Ade", landlord).expect(409);
    await decide(id).expect(200);
    const before = (await tenant.get(`/api/renewals/${id}`).expect(200)).body;
    expect(before.can).toEqual({ decide: false, cancel: false, sign: true });
    expect(JSON.stringify(before.document)).toContain("The tenant services the generator.");
    await sign(id, "Someone Else", tenant).expect(400);
    await sign(id, "Tobi Bello", tenant, false).expect(400);
    await sign(id, "Mary Obi", manager).expect(403);
    await sign(id, "Tobi Bello", outsider).expect(404);
    expect((await sign(id, " tobi bello ", tenant).expect(200)).body.complete).toBe(false);
    await sign(id, "Tobi Bello", tenant).expect(409);
    expect((await sign(id, "Lara Ade", landlord).expect(200)).body.complete).toBe(true);
    const after = (await manager.get(`/api/renewals/${id}`).expect(200)).body;
    expect(after.signatures.map((row: any) => [row.party, row.matches])).toEqual([["tenant", true], ["landlord", true]]);
    expect((await tenant.get("/api/my-renewals").expect(200)).body[0].signedBy.sort()).toEqual(["landlord", "tenant"]);
    const [next] = await db.select().from(leases).where(eq(leases.status, "upcoming"));
    expect(next.signedAt).toBeTruthy();
    // A changed agreement no longer matches what was signed.
    await db.update(leaseRenewals).set({ document: JSON.stringify({ ...after.document, title: "Other" }) });
    expect((await manager.get(`/api/renewals/${id}`).expect(200)).body.signatures[0].matches).toBe(false);
  });
});

describe("ending and reminders", () => {
  it("can be marked as not renewing until the tenant leaves", async () => {
    await lease(5);
    const mark = (ending: boolean, client = manager) => client.post("/api/leases/old/not-renewing").send({ ending });
    await mark(true, outsider).expect(404);
    await mark(true).expect(200);
    await mark(true).expect(409);
    await cron();
    expect(await sent()).toEqual(["landlord: Lease won't be renewed"]);
    expect((await db.select().from(units))[0].status).toBe("occupied");
    await mark(false).expect(200);
    await mark(true).expect(200);
    await manager.patch("/api/leases/old").send({ status: "terminated" }).expect(200);
    expect((await db.select().from(units))[0].status).toBe("vacant");
  });
  it("reminds both sides at 90, 60 and 30 days, once each", async () => {
    await lease(100);
    const { sendRenewalReminders } = await import("../../server/renewal-routes");
    const count = async (n: number) => { await sendRenewalReminders(day(n)); return (await sent()).length; };
    expect(await count(0)).toBe(0);
    expect(await count(10)).toBe(2);
    expect(await count(11)).toBe(2);
    expect(await count(41)).toBe(4);
    expect(await count(70)).toBe(6);
    expect(await count(99)).toBe(6);
    expect(await sent()).toContain("manager: Lease ending soon");
  });
  it("sends one reminder for a lease added late, and none once it is renewed", async () => {
    await lease(20);
    await Promise.all([cron(), cron()]);
    expect(await sent()).toEqual(["landlord: Lease ending soon", "manager: Lease ending soon"]);
    await pool.query("TRUNCATE notifications, rent_reminders");
    await propose(terms(day(385))).expect(201);
    await cron();
    expect(await sent()).toEqual(["landlord: Lease renewal to approve"]);
  });
  it("has a migration that can run twice", async () => {
    const migration = readFileSync("migrations/0011_lease_renewals.sql", "utf8");
    await pool.query(migration);
    await pool.query(migration);
  });
});
