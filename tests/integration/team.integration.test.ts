import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { eq } from "drizzle-orm";
import { readFileSync } from "node:fs";
import { db, pool } from "../../server/db";
import { hashPassword } from "../../server/auth";
import { createApp } from "../../server/index";
import { RULES, ruleFor } from "../../server/team-access";
import { ROLE_DEFAULTS, type Permissions, type Reports, type TeamRole } from "../../shared/team";
import { addDays, lagosDate } from "../../shared/rent";
import {
  activityLog, bookingMoney, bookings, calendarFeeds, companySettings, expenses, hotelPayouts, leaseRenewals, leases, ledgerEntries, maintenanceRequests, managementAgreements,
  notifications, payments, portfolioProperties, portfolios, properties, propertyLeads, propertyStaffAssignments, rentInstalments, teamAssignments, teamMembers, tenantApplications, units, users, type User,
} from "../../shared/schema";

vi.mock("../../server/mailer", () => ({ isEmailConfigured: () => true, deliverEmail: vi.fn().mockResolvedValue(undefined) }));

const PASSWORD = "integration-password";
let app: Awaited<ReturnType<typeof createApp>>["app"], hash = "";
async function signIn(id: string) {
  const client = request.agent(app);
  await client.post("/api/login").send({ email: `${id}@team.invalid`, password: PASSWORD }).expect(200);
  return client;
}
type Client = Awaited<ReturnType<typeof signIn>>;
let boss: Client, pm: Client, officer: Client, viewer: Client, landlord: Client, tenant: Client;

const today = lagosDate(), day = (n: number) => addDays(today, n), at = (date: string) => new Date(`${date}T00:00:00Z`);
const person = (id: string, role: User["role"]) => ({ id, name: `Name ${id}`, email: `${id}@team.invalid`, role, password: hash, kycStatus: "approved" as const });
const member = (userId: string, role: TeamRole, over: { confirmLimit?: string; permissions?: Partial<Permissions>; reports?: Partial<Reports>; companyId?: string } = {}) => ({
  userId, companyId: over.companyId ?? "boss", role, confirmLimit: over.confirmLimit ?? "0",
  permissions: { ...ROLE_DEFAULTS[role].permissions, ...over.permissions }, reports: { ...ROLE_DEFAULTS[role].reports, ...over.reports },
});
const change = (userId: string, values: { confirmLimit?: string; permissions?: Partial<Permissions>; reports?: Partial<Reports> }, role: TeamRole) => {
  const { userId: _, companyId, role: __, ...rest } = member(userId, role, values);
  return db.update(teamMembers).set(rest).where(eq(teamMembers.userId, userId));
};
const told = async (title: string) => (await db.select().from(notifications)).filter((row) => row.title === title).map((row) => row.userId).sort();
const log = async () => (await db.select().from(activityLog).orderBy(activityLog.id)).map((row) => `${row.actorId}: ${row.action}`);

/** One of everything on a property, named after it. */
async function furnish(p: string, tenantId: string) {
  const unit = (id: string, rentalType: "tenancy" | "shortlet" | "hotel") => ({ id: `${p}-${id}`, propertyId: p, unitNumber: id, type: "apartment" as const, rentAmount: "100000", rentalType });
  await db.insert(units).values([{ ...unit("flat", "tenancy"), status: "occupied", currentTenantId: tenantId }, unit("empty", "tenancy"), unit("short", "shortlet"), unit("room", "hotel")]);
  await db.insert(leases).values({ id: `${p}-lease`, unitId: `${p}-flat`, tenantId, propertyId: p, status: "active", startDate: at(day(-30)), endDate: at(day(60)), rentAmount: "100000", rentFrequency: "monthly" });
  await db.insert(rentInstalments).values({ id: `${p}-due`, leaseId: `${p}-lease`, sequence: 1, dueDate: day(-10), periodEnd: day(60), amount: "500000" });
  await db.insert(payments).values({ id: `${p}-pay`, tenantId, unitId: `${p}-flat`, leaseId: `${p}-lease`, instalmentId: `${p}-due`, amount: "50000", paymentMethod: "cash", status: "pending", period: day(-10).slice(0, 7), recordedBy: tenantId });
  await db.insert(maintenanceRequests).values({ id: `${p}-repair`, unitId: `${p}-flat`, propertyId: p, requestedBy: tenantId, title: "Tap", description: "Leaks", category: "plumbing" });
  await db.insert(expenses).values({ id: `${p}-cost`, propertyId: p, category: "operating", description: "Diesel", amount: "20000", expenseDate: at(today), status: "pending", createdBy: "boss", paidFrom: "manager" });
  await db.insert(bookings).values({ id: `${p}-stay`, unitId: `${p}-short`, propertyId: p, kind: "guest", checkIn: today, checkOut: day(3), guestName: "Ada", accommodation: "90000", cleaningFee: "10000", deposit: "30000", createdBy: "boss" });
  await db.insert(bookingMoney).values({ id: `${p}-money`, bookingId: `${p}-stay`, type: "payment", status: "checking", amount: "40000", paidOn: today, recordedBy: "boss", enteredBy: null });
  await db.insert(calendarFeeds).values({ id: `${p}-feed`, unitId: `${p}-short`, source: "airbnb", exportToken: `${p}-token` });
  await db.insert(hotelPayouts).values({ id: `${p}-payout`, propertyId: p, periodFrom: day(-5), periodTo: day(-4), paidOn: day(-3), revenue: "60000", deductions: "0", amount: "60000", recordedBy: "boss" });
  await db.insert(leaseRenewals).values({ id: `${p}-renewal`, leaseId: `${p}-lease`, startDate: day(61), endDate: day(400), rentAmount: "120000", rentFrequency: "annual", instalments: [{ dueDate: day(61), periodEnd: day(400), amount: "120000" }], document: "{}", proposedBy: "boss" });
  await db.insert(tenantApplications).values({ id: `${p}-applicant`, propertyId: p, unitId: `${p}-empty`, name: "Ngozi", email: `${p}@applicant.invalid`, startDate: today, rentAmount: "100000", rentFrequency: "monthly", linkExpiresAt: at(day(5)) });
}

beforeAll(async () => {
  hash = await hashPassword(PASSWORD);
  process.env.CRON_SECRET = "cron-secret";
  ({ app } = await createApp());
});
beforeEach(async () => {
  await pool.query("TRUNCATE TABLE auth_throttle, session, rent_reminders, users CASCADE");
  await db.insert(users).values([
    person("boss", "property_manager"), person("rival", "property_manager"), person("landlord", "landlord"), person("landlord2", "landlord"),
    person("pm", "portfolio_staff"), person("officer", "portfolio_staff"), person("viewer", "portfolio_staff"), person("rivalstaff", "portfolio_staff"),
    person("t1", "tenant"), person("t2", "tenant"), person("t3", "tenant"), person("fixer", "maintenance_staff"),
  ]);
  const property = (id: string, managerId: string, ownerId = "landlord") => ({ id, name: `House ${id}`, address: "1 Palm Road", region: "Lagos", ownerId, managerId });
  await db.insert(properties).values([property("mine", "boss"), property("other", "boss"), property("far", "boss", "landlord2"), property("foreign", "rival", "landlord2")]);
  await furnish("mine", "t1");
  await furnish("other", "t2");
  await furnish("foreign", "t3");
  await db.insert(teamMembers).values([member("pm", "portfolio_manager", { confirmLimit: "100000" }), member("officer", "officer"), member("viewer", "viewer"), member("rivalstaff", "portfolio_manager", { companyId: "rival", confirmLimit: "9000000" })]);
  await db.insert(portfolios).values({ id: "set", companyId: "boss", name: "Lekki" });
  await db.insert(portfolioProperties).values({ portfolioId: "set", propertyId: "mine" });
  await db.insert(teamAssignments).values([{ userId: "pm", portfolioId: "set" }, { userId: "officer", propertyId: "mine" }, { userId: "viewer", propertyId: "mine" }]);
  [boss, pm, officer, viewer, landlord, tenant] = await Promise.all(["boss", "pm", "officer", "viewer", "landlord", "t1"].map(signIn));
});
afterAll(() => pool.end());

const everyRoute = () => (app._router.stack as any[]).filter((layer) => layer.route).flatMap(({ route }) => Object.keys(route.methods).map((method) => [method.toUpperCase(), String(route.path)] as const));
const own = (place: string) => ({ property: "", unit: "-flat", lease: "-lease", expense: "-cost", repair: "-repair", payment: "-pay", instalment: "-due", renewal: "-renewal", application: "-applicant", payout: "-payout", booking: "-stay", money: "-money", feed: "-feed" } as Record<string, string>)[place];
/** An address from the rules, pointed at one property's records. */
const addressOf = (key: string, p: string) => {
  const [method, path] = key.split(" ");
  return { method: method.toLowerCase() as "get", url: path.replace(/:(\w+)/g, (_, name) => (name === "_" ? today : `${p}${own(name)}`)) };
};

describe("the gate", () => {
  it("has a rule for every address in the app, so nothing is open or closed by accident", () => {
    const routes = everyRoute();
    expect(routes.length).toBeGreaterThan(100);
    const missing = routes.filter(([method, path]) => path.startsWith("/api") && !ruleFor(method, path.replace(/:\w+/g, "x")));
    expect(missing).toEqual([]);
    const known = new Set(routes.map(([method, path]) => `${method} ${path.replace(/:\w+/g, ":")}`));
    expect(Object.keys(RULES).filter((key) => !known.has(key.replace(/:\w+/g, ":")))).toEqual([]);
  });
  it("refuses staff an address it doesn't know", async () => {
    await pm.get("/api/something-new").expect(403);
    await boss.get("/api/something-new").expect(404);
  });
  it.each(["other", "far", "foreign", "nowhere"])("never lets anyone on the team reach %s by naming its records", async (place) => {
    // Everything switched on, so only the property can be what stops them.
    const all = { permissions: Object.fromEntries(Object.keys(ROLE_DEFAULTS.viewer.permissions).map((key) => [key, true])) as Permissions, reports: Object.fromEntries(Object.keys(ROLE_DEFAULTS.viewer.reports).map((key) => [key, "download"])) as Reports, confirmLimit: "99999999" };
    for (const id of ["pm", "officer", "viewer"]) await change(id, all, "officer");
    const before = (await pool.query("SELECT (SELECT COUNT(*) FROM payments) p, (SELECT COUNT(*) FROM ledger_entries) l, (SELECT COUNT(*) FROM units) u, (SELECT COUNT(*) FROM leases) s")).rows;
    const reached: string[] = [];
    for (const [key, rule] of Object.entries(RULES)) {
      if (rule.need === "self") continue;
      const named = key.match(/:(\w+)/g)?.some((name) => name !== ":_");
      const bodies: Record<string, string>[] = Object.entries(rule.body ?? {}).map(([field, kind]) => ({ [field]: `${place}${own(kind)}` }));
      if (!named && !bodies.length) continue;
      for (const client of [pm, officer, viewer]) for (const body of named ? [{}] : bodies) {
        const { method, url } = addressOf(key, place);
        const { status } = await client[method](url).send(body);
        if (status !== 404 && status !== 403) reached.push(`${key} ${JSON.stringify(body)} ${status}`);
        if (status === 403 && rule.need !== "owner") reached.push(`${key} refused for the wrong reason`);
      }
    }
    expect(reached).toEqual([]);
    expect((await pool.query("SELECT (SELECT COUNT(*) FROM payments) p, (SELECT COUNT(*) FROM ledger_entries) l, (SELECT COUNT(*) FROM units) u, (SELECT COUNT(*) FROM leases) s")).rows).toEqual(before);
  });
  it("can't be slipped past by mixing in a record from another property", async () => {
    await officer.post("/api/payments").send({ unitId: "mine-flat", instalmentId: "other-due", amount: "1000", paymentMethod: "cash" }).expect(404);
    await officer.post("/api/payments").send({ unitId: ["mine-flat"], instalmentId: "other-due" }).expect(400);
    await officer.post("/api/leases").send({ propertyId: "mine", unitId: "other-empty", tenantId: "t1" }).expect(404);
    await officer.post("/api/expenses").send({ propertyId: "mine", unitId: "other-flat" }).expect(404);
    await officer.post("/api/applications").send({ name: "X", email: "x@x.co" }).expect(400);
    await officer.get("/api/properties/mine%2F..%2Fother").expect(404);
    await officer.get("/API/Properties/other").expect(404);
    await officer.get("/api/properties/other/").expect(404);
    await officer.head("/api/properties/other").expect(404);
    const upload = await officer.post("/api/maintenance").field("unitId", "other-flat").field("propertyId", "other").field("title", "x").field("description", "x").field("category", "x");
    expect(upload.status).toBe(403);
    await officer.post("/api/maintenance").field("unitId", "mine-flat").field("propertyId", "mine").field("title", "Door").field("description", "Stuck").field("category", "other").expect(201);
  });
  it("keeps owner-only work with the owner", async () => {
    for (const [key, rule] of Object.entries(RULES)) {
      if (rule.need !== "owner") continue;
      const { method, url } = addressOf(key, "mine");
      expect([key, (await pm[method](url).send({})).status]).toEqual([key, 403]);
    }
  });
  it("gives viewers nothing to change", async () => {
    for (const [key, rule] of Object.entries(RULES)) {
      if (!rule.log) continue;
      const { method, url } = addressOf(key, "mine");
      expect([key, (await viewer[method](url).send({})).status]).toEqual([key, 403]);
    }
  });
  it("names who a repair was given to, but only on repairs someone can already see", async () => {
    await pool.query("UPDATE maintenance_requests SET assigned_to = 'fixer' WHERE id IN ('mine-repair', 'other-repair', 'foreign-repair')");
    const named = async (client: Client) => (await client.get("/api/maintenance").expect(200)).body.map((row: any) => `${row.id} ${row.assigneeName}`).sort();
    expect(await named(viewer)).toEqual(["mine-repair Name fixer"]);
    expect(await named(boss)).toEqual(["mine-repair Name fixer", "other-repair Name fixer"]);
    expect(await named(landlord)).toEqual(["mine-repair Name fixer", "other-repair Name fixer"]);
    await pool.query("UPDATE maintenance_requests SET assigned_to = NULL WHERE id = 'mine-repair'");
    expect(await named(viewer)).toEqual(["mine-repair null"]);
  });
  it("lists only what someone looks after", async () => {
    for (const client of [pm, officer, viewer]) {
      expect((await client.get("/api/properties").expect(200)).body.map((row: any) => row.id)).toEqual(["mine"]);
      expect((await client.get("/api/tenants").expect(200)).body.map((row: any) => row.id)).toEqual(["t1"]);
      expect((await client.get("/api/leases").expect(200)).body.map((row: any) => row.id)).toEqual(["mine-lease"]);
      expect((await client.get("/api/maintenance").expect(200)).body.map((row: any) => row.id)).toEqual(["mine-repair"]);
      expect((await client.get("/api/payments").expect(200)).body.map((row: any) => row.id)).toEqual(["mine-pay"]);
      expect((await client.get("/api/rent-schedule").expect(200)).body.map((row: any) => row.propertyId)).toEqual(["mine"]);
      expect((await client.get("/api/renewals").expect(200)).body.leases.map((row: any) => row.leaseId)).toEqual(["mine-lease"]);
      expect((await client.get("/api/hotels").expect(200)).body.map((row: any) => row.id)).toEqual(["mine"]);
      expect((await client.get(`/api/shortlets/calendar?from=${today}&to=${day(7)}`).expect(200)).body.units.map((row: any) => row.id)).toEqual(["mine-short"]);
      expect((await client.get("/api/dashboard/stats").expect(200)).body).toMatchObject({ totalProperties: 1, pendingRequests: 1 });
      expect((await client.get("/api/financial-summary").expect(200)).body.properties.map((row: any) => row.propertyId)).toEqual(["mine"]);
    }
    expect((await pm.get("/api/expenses").expect(200)).body.map((row: any) => row.id)).toEqual(["mine-cost"]);
    expect((await pm.get("/api/counterparties").expect(200)).body.map((row: any) => row.id)).toEqual(["landlord"]);
    expect((await boss.get("/api/properties").expect(200)).body).toHaveLength(3);
  });
  it("follows the property: nothing is left once the company stops managing it", async () => {
    await pm.get("/api/properties/mine").expect(200);
    await db.update(properties).set({ managerId: "rival" }).where(eq(properties.id, "mine"));
    await pm.get("/api/properties/mine").expect(404);
    expect((await pm.get("/api/properties").expect(200)).body).toEqual([]);
  });
});

describe("the team", () => {
  const invite = (body: object) => boss.post("/api/team/members").send({ name: "New Person", email: "new@team.invalid", role: "officer", ...body });
  it("adds someone with their own login, seeing nothing until given a property", async () => {
    const { body } = await invite({}).expect(201);
    expect(body).toMatchObject({ inviteEmailSent: true, user: { role: "portfolio_staff" } });
    expect(body.user.password).toBeUndefined();
    const fresh = request.agent(app);
    const me = (await fresh.post("/api/login").send({ email: "new@team.invalid", password: body.temporaryPassword }).expect(200)).body;
    expect(me).toMatchObject({ role: "property_manager", team: { role: "officer", companyName: "Name boss", permissions: ROLE_DEFAULTS.officer.permissions } });
    expect((await fresh.get("/api/user").expect(200)).body).toEqual(me);
    expect((await fresh.get("/api/properties").expect(200)).body).toEqual([]);
    expect((await fresh.get("/api/rent-schedule").expect(200)).body).toEqual([]);
    await fresh.get(`/api/shortlets/calendar?from=${today}&to=${day(7)}`).expect(200);
    await boss.put(`/api/team/members/${body.user.id}/assignments`).send({ portfolioIds: ["set"], propertyIds: ["far"] }).expect(200);
    expect((await fresh.get("/api/properties").expect(200)).body.map((row: any) => row.id).sort()).toEqual(["far", "mine"]);
    await invite({}).expect(409);
    await invite({ email: "t1@team.invalid" }).expect(409);
  });
  it("signs a paused person out at once, and keeps what they did", async () => {
    await officer.post("/api/properties/mine/units").send({ unitNumber: "9", type: "room", rentAmount: "5000" }).expect(201);
    await boss.patch("/api/team/members/officer").send({ status: "suspended" }).expect(200);
    await officer.get("/api/properties").expect(401);
    const back = await request(app).post("/api/login").send({ email: "officer@team.invalid", password: PASSWORD }).expect(403);
    expect(back.body.error).toMatch(/paused/);
    await request(app).post("/api/login").send({ email: "officer@team.invalid", password: "wrong-password" }).expect(400);
    expect(await log()).toContain("officer: Added a unit");
    await boss.patch("/api/team/members/officer").send({ status: "active" }).expect(200);
    await (await signIn("officer")).get("/api/properties/mine").expect(200);
  });
  it("stops a session that outlived the pause", async () => {
    await db.update(teamMembers).set({ status: "suspended" }).where(eq(teamMembers.userId, "officer"));
    await officer.get("/api/properties").expect(401);
  });
  it("applies a change of permission straight away", async () => {
    await officer.patch("/api/units/mine-empty").send({ unitNumber: "E1" }).expect(200);
    await boss.patch("/api/team/members/officer").send({ permissions: { ...ROLE_DEFAULTS.officer.permissions, units: false } }).expect(200);
    await officer.patch("/api/units/mine-empty").send({ unitNumber: "E2" }).expect(403);
    await boss.patch("/api/team/members/officer").send({ permissions: { units: true } }).expect(400);
    await boss.patch("/api/team/members/officer").send({ permissions: { ...ROLE_DEFAULTS.officer.permissions, everything: true } }).expect(400);
  });
  it("keeps companies apart", async () => {
    await boss.patch("/api/team/members/rivalstaff").send({ status: "suspended" }).expect(404);
    await boss.put("/api/team/members/rivalstaff/assignments").send({ portfolioIds: [], propertyIds: [] }).expect(404);
    await boss.put("/api/team/members/officer/assignments").send({ portfolioIds: [], propertyIds: ["foreign"] }).expect(404);
    await boss.post("/api/team/portfolios").send({ name: "X", propertyIds: ["foreign"] }).expect(404);
    await boss.post("/api/team/assignments").send({ userId: "officer", propertyId: "foreign", assigned: true }).expect(404);
    await boss.post("/api/team/handover").send({ fromId: "officer", toId: "rivalstaff" }).expect(404);
    const rival = await signIn("rival");
    await rival.put("/api/team/portfolios/set").send({ name: "Mine now", propertyIds: [] }).expect(404);
    await rival.delete("/api/team/portfolios/set").expect(404);
    expect((await rival.get("/api/team").expect(200)).body.members.map((row: any) => row.id)).toEqual(["rivalstaff"]);
    expect((await rival.get("/api/team/activity").expect(200)).body.rows.map((row: any) => row.actorId)).not.toContain("boss");
    await landlord.get("/api/team").expect(403);
    await tenant.post("/api/team/members").send({}).expect(403);
  });
  it("manages portfolios, with one name each", async () => {
    const { body } = await boss.post("/api/team/portfolios").send({ name: "Ikoyi", propertyIds: ["other", "other"] }).expect(201);
    await boss.post("/api/team/portfolios").send({ name: " lekki ", propertyIds: [] }).expect(409);
    await boss.put(`/api/team/portfolios/${body.id}`).send({ name: "LEKKI", propertyIds: [] }).expect(409);
    await boss.put("/api/team/portfolios/set").send({ name: "Lekki", propertyIds: ["mine", "far"] }).expect(200);
    expect((await pm.get("/api/properties").expect(200)).body).toHaveLength(2);
    await boss.delete("/api/team/portfolios/set").expect(200);
    expect((await pm.get("/api/properties").expect(200)).body).toEqual([]);
  });
  it("lets a portfolio manager place officers, but only on their own properties", async () => {
    const seen = (await pm.get("/api/team").expect(200)).body;
    expect(seen.members.map((row: any) => row.id)).toEqual(["officer", "viewer"]);
    expect(JSON.stringify(seen)).not.toMatch(/confirmLimit|permissions|other/);
    await pm.post("/api/team/assignments").send({ userId: "officer", propertyId: "mine", assigned: false }).expect(200);
    await officer.get("/api/properties/mine").expect(404);
    await pm.post("/api/team/assignments").send({ userId: "officer", propertyId: "mine", assigned: true }).expect(200);
    await pm.post("/api/team/assignments").send({ userId: "officer", propertyId: "other", assigned: true }).expect(404);
    await pm.post("/api/team/assignments").send({ userId: "pm", propertyId: "mine", assigned: false }).expect(403);
    await pm.put("/api/team/properties/mine/lead").send({ userId: "officer" }).expect(200);
    await officer.get("/api/team").expect(403);
    await boss.put("/api/team/members/viewer/assignments").send({ portfolioIds: ["set"], propertyIds: [] }).expect(200);
    await pm.post("/api/team/assignments").send({ userId: "viewer", propertyId: "mine", assigned: false }).expect(409);
  });
  it("hands everything over in one step", async () => {
    await db.insert(teamAssignments).values({ userId: "pm", propertyId: "far" });
    await boss.put("/api/team/properties/far/lead").send({ userId: "pm" }).expect(200);
    await boss.post("/api/team/handover").send({ fromId: "pm", toId: "officer" }).expect(200);
    expect((await pm.get("/api/properties").expect(200)).body).toEqual([]);
    expect((await officer.get("/api/properties").expect(200)).body.map((row: any) => row.id).sort()).toEqual(["far", "mine"]);
    expect(await db.select().from(propertyLeads)).toEqual([{ propertyId: "far", userId: "officer" }]);
    await boss.post("/api/team/handover").send({ fromId: "pm", toId: "officer" }).expect(409);
    await boss.post("/api/team/handover").send({ fromId: "officer", toId: "officer" }).expect(400);
  });
});

describe("hidden reports", () => {
  it("refuses them and leaves their figures out of shared ones", async () => {
    await officer.get("/api/balances").expect(403);
    await officer.get(`/api/statement?counterpartyId=landlord&from=${today}&to=${today}`).expect(403);
    const summary = (await officer.get("/api/financial-summary").expect(200)).body;
    expect(summary.totals).toMatchObject({ collectedRent: null, operatingExpenses: null, netOperatingIncome: null });
    expect(summary.totals.expectedRent).toEqual(expect.any(Number));
    expect(summary.properties[0].netOperatingIncome).toBeNull();
    await change("viewer", { reports: { rent: "hidden", income: "hidden", occupancy: "hidden", shortlets: "hidden", hotels: "hidden", maintenance: "hidden" } }, "viewer");
    for (const url of ["/api/financial-summary", "/api/payments", "/api/rent-schedule", "/api/expenses", "/api/maintenance", "/api/hotels", "/api/hotels/mine", `/api/hotels/mine/report?from=${today}&to=${today}`, `/api/shortlets/reports?from=${today}&to=${today}`, `/api/shortlets/calendar?from=${today}&to=${day(3)}`, "/api/shortlets/bookings/mine-stay", "/api/checks"]) {
      expect([url, (await viewer.get(url)).status]).toEqual([url, 403]);
    }
    await viewer.get("/api/properties/mine").expect(200);
  });
  it("never gives away the company's fees", async () => {
    await db.insert(managementAgreements).values({ id: "terms", landlordId: "landlord", managerId: "boss", status: "confirmed", startDate: day(-100), defaultCollector: "manager", proposedBy: "boss" });
    await boss.patch("/api/payments/mine-pay").send({ status: "completed" }).expect(200);
    await boss.patch("/api/payments/other-pay").send({ status: "completed" }).expect(200);
    const url = `/api/statement?counterpartyId=landlord&from=${day(-1)}&to=${today}`;
    const full = (await boss.get(url).expect(200)).body;
    expect(full.totals).toMatchObject({ income: "100000.00", fees: "5000.00" });
    const seen = (await pm.get(url).expect(200)).body;
    expect(seen).toMatchObject({ opening: null, closing: null, totals: { income: "50000.00", fees: null } });
    expect(seen.lines.map((line: any) => [line.kind, line.balance, line.managerOwes])).toEqual([["income", null, null]]);
    expect(seen.byProperty).toEqual([{ propertyId: "mine", propertyName: "House mine", income: "50000.00", fees: null, expenses: "0.00", net: null }]);
    expect((await pm.get("/api/balances").expect(200)).body).toMatchObject([{ counterpartyId: "landlord", managerOwes: null }]);
    await pm.get(`/api/statement?counterpartyId=landlord2&from=${today}&to=${today}`).expect(404);
    await pm.get("/api/agreements").expect(403);
    expect((await pm.get(`/api/hotels/mine/report?from=${today}&to=${today}`).expect(200)).body.total.fees).toBeNull();
    // With fees shown, part of a landlord's account still isn't passed off as the whole of it.
    await change("pm", { confirmLimit: "100000", reports: { fees: "view" } }, "portfolio_manager");
    expect((await pm.get(url).expect(200)).body).toMatchObject({ closing: null, totals: { fees: "2500.00" } });
    await db.insert(teamAssignments).values({ userId: "pm", propertyId: "other" });
    expect((await pm.get(url).expect(200)).body).toMatchObject({ closing: full.closing, totals: { income: "100000.00", fees: "5000.00" } });
    expect((await pm.get("/api/balances").expect(200)).body[0].managerOwes).toBe("95000.00");
  });
});

describe("money", () => {
  const rent = (client: Client, amount: string) => client.post("/api/payments").send({ instalmentId: "mine-due", amount, paymentMethod: "cash", status: "completed" });
  const posted = async () => (await db.select().from(ledgerEntries)).filter((row) => row.kind !== "percent_fee").map((row) => `${row.kind} ${row.amount}`);
  const waiting = async (client: Client) => (await client.get("/api/checks").expect(200)).body.map((row: any) => [row.kind, row.id, row.canConfirm]);

  it("counts a portfolio manager's rent at once up to their limit, and holds the rest", async () => {
    expect((await rent(pm, "100000").expect(201)).body).toMatchObject({ status: "completed", enteredBy: "pm" });
    expect(await posted()).toEqual(["income 100000.00"]);
    const { body } = await rent(pm, "100000.01").expect(201);
    expect(body).toMatchObject({ status: "pending", verifiedAt: null });
    expect(await told("Rent payment to check")).toEqual(["boss"]);
    await pm.patch(`/api/payments/${body.id}`).send({ status: "completed" }).expect(403);
    await pm.patch(`/api/payments/${body.id}`).send({ status: "completed", paidAmount: "5" }).expect(403);
    await pm.patch(`/api/payments/${body.id}`).send({ status: "failed" }).expect(403);
    await boss.patch(`/api/payments/${body.id}`).send({ status: "completed" }).expect(200);
    expect(await posted()).toEqual(["income 100000.00", "income 100000.01"]);
  });
  it("holds everything an officer records until someone else confirms it", async () => {
    const { body } = await rent(officer, "60000").expect(201);
    expect(body).toMatchObject({ status: "pending", enteredBy: "officer" });
    expect(await told("Rent payment to check")).toEqual(["boss", "pm"]);
    await officer.patch(`/api/payments/${body.id}`).send({ status: "completed" }).expect(403);
    expect(await waiting(officer)).toContainEqual(["rent", body.id, false]);
    expect(await waiting(pm)).toContainEqual(["rent", body.id, true]);
    expect((await waiting(pm)).flat()).not.toContain("other-pay");
    await pm.patch(`/api/payments/${body.id}`).send({ status: "completed" }).expect(200);
    expect(await posted()).toEqual(["income 60000.00"]);
    await officer.post(`/api/payments/${body.id}/reverse`).send({ reason: "Bounced" }).expect(403);
    await pm.post(`/api/payments/${body.id}/reverse`).send({ reason: "Bounced" }).expect(200);
  });
  it("applies the limit to rent a tenant reports, and to reversing", async () => {
    await db.update(payments).set({ amount: "150000" }).where(eq(payments.id, "mine-pay"));
    await pm.patch("/api/payments/mine-pay").send({ status: "completed" }).expect(403);
    await boss.patch("/api/payments/mine-pay").send({ status: "completed" }).expect(200);
    await pm.post("/api/payments/mine-pay/reverse").send({ reason: "Bounced" }).expect(403);
    await boss.post("/api/payments/mine-pay/reverse").send({ reason: "Bounced" }).expect(200);
  });

  const cost = (client: Client, amount: string) => client.post("/api/expenses").send({ propertyId: "mine", category: "operating", description: "Paint", amount, expenseDate: new Date().toISOString() });
  const landlordSees = async (id: string) => (await landlord.get("/api/expenses").expect(200)).body.some((row: any) => row.id === id);
  it("checks an officer's expense before the landlord hears of it", async () => {
    const { body } = await cost(officer, "30000").expect(201);
    expect(body).toMatchObject({ status: "checking", enteredBy: "officer", createdBy: "boss" });
    expect(await told("Expense to check")).toEqual(["boss", "pm"]);
    expect(await told("Expense needs your approval")).toEqual([]);
    expect(await landlordSees(body.id)).toBe(false);
    await landlord.post(`/api/expenses/${body.id}/decision`).send({ approve: true }).expect(409);
    await landlord.patch(`/api/expenses/${body.id}`).send({ amount: "1" }).expect(404);
    await landlord.post(`/api/expenses/${body.id}/check`).send({ approve: true }).expect(404);
    await officer.post(`/api/expenses/${body.id}/check`).send({ approve: true }).expect(403);
    await pm.post(`/api/expenses/${body.id}/check`).send({ approve: true }).expect(200);
    await pm.post(`/api/expenses/${body.id}/check`).send({ approve: true }).expect(409);
    expect(await told("Expense needs your approval")).toEqual(["landlord"]);
    expect(await landlordSees(body.id)).toBe(true);
    await landlord.post(`/api/expenses/${body.id}/decision`).send({ approve: true }).expect(200);
    expect(await posted()).toEqual(["expense 30000.00"]);
    expect(await told("Expense approved")).toEqual(["boss", "officer"]);
  });
  it("sends a changed expense back to be checked", async () => {
    const { body } = await cost(pm, "30000").expect(201);
    expect(body).toMatchObject({ status: "pending", checkedBy: "pm" });
    expect((await officer.patch(`/api/expenses/${body.id}`).send({ amount: "900000" }).expect(200)).body).toMatchObject({ status: "checking", checkedBy: null });
    await landlord.post(`/api/expenses/${body.id}/decision`).send({ approve: true }).expect(409);
    await pm.post(`/api/expenses/${body.id}/check`).send({ approve: true }).expect(403);
    await pm.patch(`/api/expenses/${body.id}`).send({ amount: "10" }).expect(200);
    await boss.post(`/api/expenses/${body.id}/check`).send({ approve: false, reason: "Wrong" }).expect(200);
    expect(await landlordSees(body.id)).toBe(false);
  });
  it("lets staff take back only their own waiting entry", async () => {
    const mine = (await cost(officer, "100").expect(201)).body.id, theirs = (await cost(pm, "100").expect(201)).body.id;
    await officer.post(`/api/expenses/${theirs}/void`).send({ reason: "Mistake" }).expect(403);
    await officer.post(`/api/expenses/${mine}/void`).send({ reason: "Mistake" }).expect(200);
    expect(await told("Expense cancelled")).toEqual([]);
    expect(await landlordSees(mine)).toBe(false);
  });
  it("checks an officer's repair estimate before asking the landlord", async () => {
    const shown = async (client: Client) => (await client.get("/api/maintenance").expect(200)).body.find((row: any) => row.id === "mine-repair").estimatedCost;
    expect((await officer.patch("/api/maintenance/mine-repair").send({ estimatedCost: "80000" }).expect(200)).body.costChecking).toBe(true);
    expect([await shown(pm), await shown(landlord), await shown(tenant)]).toEqual(["80000.00", null, null]);
    expect(await told("Repair cost needs your approval")).toEqual([]);
    await landlord.post("/api/maintenance/mine-repair/approve-cost").send({ amount: "80000" }).expect(409);
    await pm.post("/api/maintenance/mine-repair/check-cost").send({ amount: "70000", approve: true }).expect(409);
    await pm.post("/api/maintenance/mine-repair/check-cost").send({ amount: "80000", approve: true }).expect(200);
    expect(await shown(landlord)).toBe("80000.00");
    await landlord.post("/api/maintenance/mine-repair/approve-cost").send({ amount: "80000" }).expect(200);
    await officer.patch("/api/maintenance/mine-repair").send({ estimatedCost: "95000" }).expect(200);
    await boss.post("/api/maintenance/mine-repair/check-cost").send({ amount: "95000", approve: false }).expect(200);
    expect(await shown(pm)).toBe("80000.00");
    expect((await pm.patch("/api/maintenance/mine-repair").send({ estimatedCost: "90000" }).expect(200)).body.costChecking).toBe(false);
  });
  const money = (client: Client, body: object) => client.post("/api/shortlets/bookings/mine-stay/money").send({ paidOn: today, method: "cash", ...body });
  const totals = async (client: Client = boss) => (await client.get("/api/shortlets/bookings/mine-stay").expect(200)).body.totals;
  it("holds an officer's guest payment, and never counts it twice", async () => {
    await db.delete(bookingMoney);
    expect((await money(officer, { type: "payment", stay: "60000", deposit: "30000" }).expect(201)).body.status).toBe("checking");
    expect(await totals()).toMatchObject({ paid: "0.00", paymentChecking: "60000.00", depositHeld: "0.00", depositChecking: "30000.00" });
    expect((await landlord.get("/api/shortlets/bookings/mine-stay").expect(200)).body.money).toEqual([]);
    await money(officer, { type: "payment", stay: "50000" }).expect(409);
    await money(boss, { type: "payment", deposit: "1" }).expect(409);
    const rows = await db.select().from(bookingMoney);
    for (const row of rows) {
      await officer.post(`/api/shortlets/money/${row.id}/check`).send({ approve: true }).expect(403);
      await pm.post(`/api/shortlets/money/${row.id}/check`).send({ approve: true }).expect(200);
      await pm.post(`/api/shortlets/money/${row.id}/check`).send({ approve: true }).expect(409);
    }
    expect(await totals()).toMatchObject({ paid: "60000.00", depositHeld: "30000.00", accommodationPaid: "60000.00", paymentChecking: "0.00" });
    expect(await posted()).toEqual(["income 60000.00"]);
    await officer.post(`/api/shortlets/money/${rows[0].id}/reverse`).send({ reason: "Mistake" }).expect(403);
  });
  it("sends an officer's refund and kept deposit to the company, then the landlord", async () => {
    await db.delete(bookingMoney);
    await money(boss, { type: "payment", stay: "100000", deposit: "30000" }).expect(201);
    expect((await money(officer, { type: "refund", amount: "20000", reason: "Left early" }).expect(201)).body.status).toBe("checking");
    expect((await money(officer, { type: "settle_deposit", keep: "10000", reason: "Broken lamp" }).expect(201)).body.status).toBe("checking");
    expect(await totals()).toMatchObject({ refunded: "0.00", refundable: "80000.00", depositHeld: "30000.00", depositFree: "0.00" });
    await money(boss, { type: "settle_deposit" }).expect(409);
    expect(await told("Shortlet refund to approve")).toEqual([]);
    for (const row of (await db.select().from(bookingMoney)).filter((row) => row.status === "checking")) {
      await landlord.post(`/api/shortlets/money/${row.id}/decision`).send({ approve: true }).expect(409);
      const after = (await pm.post(`/api/shortlets/money/${row.id}/check`).send({ approve: true }).expect(200)).body;
      expect([after.type, after.status]).toEqual([row.type, row.type === "deposit_return" ? "completed" : "pending"]);
      if (after.status === "pending") await landlord.post(`/api/shortlets/money/${row.id}/decision`).send({ approve: true }).expect(200);
    }
    expect(await told("Shortlet refund to approve")).toEqual(["landlord"]);
    expect(await told("Shortlet refund approved")).toEqual(["boss", "officer"]);
    expect(await totals()).toMatchObject({ refunded: "20000.00", depositHeld: "0.00" });
  });
  it("lets an officer withdraw their own request, quietly if the landlord never saw it", async () => {
    await db.delete(bookingMoney);
    await money(boss, { type: "payment", stay: "100000" }).expect(201);
    const mine = (await money(officer, { type: "refund", amount: "5000", reason: "Noise" }).expect(201)).body.id, theirs = (await money(pm, { type: "refund", amount: "5000", reason: "Noise" }).expect(201)).body.id;
    await officer.post(`/api/shortlets/money/${theirs}/decision`).send({ approve: false }).expect(403);
    await officer.post(`/api/shortlets/money/${mine}/decision`).send({ approve: true }).expect(403);
    await officer.post(`/api/shortlets/money/${mine}/decision`).send({ approve: false }).expect(200);
    expect(await told("Shortlet refund withdrawn")).toEqual([]);
  });
  it("lets a portfolio manager record hotel payouts up to their limit, and officers none", async () => {
    const payout = (client: Client, revenue: string) => client.post("/api/hotels/mine/payouts").send({ periodFrom: day(-2), periodTo: day(-1), paidOn: today, revenue, confirmed: true });
    await payout(officer, "100").expect(403);
    await payout(pm, "100001").expect(403);
    await payout(pm, "100000").expect(200);
    await officer.post("/api/hotels/payouts/mine-payout/reverse").send({ reason: "Mistake" }).expect(403);
    await pm.post("/api/hotels/payouts/mine-payout/reverse").send({ reason: "Mistake" }).expect(200);
  });
  it("changes nothing for the company's own account", async () => {
    expect((await rent(boss, "300000").expect(201)).body).toMatchObject({ status: "completed", enteredBy: null });
    expect((await cost(boss, "900000").expect(201)).body).toMatchObject({ status: "pending", enteredBy: null });
    expect(await told("Expense needs your approval")).toEqual(["landlord"]);
  });
});

describe("alerts and oversight", () => {
  const report = () => tenant.post("/api/maintenance").send({ unitId: "mine-flat", propertyId: "mine", title: "Leak", description: "Wet", category: "plumbing" }).expect(201);
  it("goes to whoever is responsible, with the owner copied in only if they want it", async () => {
    await report();
    expect(await told("New Maintenance Request")).toEqual(["boss", "landlord"]);
    await boss.put("/api/team/properties/mine/lead").send({ userId: "officer" }).expect(200);
    await db.delete(notifications);
    await report();
    expect(await told("New Maintenance Request")).toEqual(["boss", "landlord", "officer"]);
    await boss.patch("/api/team/settings").send({ copyAlerts: false }).expect(200);
    await db.delete(notifications);
    await report();
    expect(await told("New Maintenance Request")).toEqual(["landlord", "officer"]);
    // Nobody to answer it, so it comes back to the owner.
    await boss.put("/api/team/members/officer/assignments").send({ portfolioIds: [], propertyIds: [] }).expect(200);
    await db.delete(notifications);
    await report();
    expect(await told("New Maintenance Request")).toEqual(["boss", "landlord"]);
  });
  it("doesn't tell someone what their reports hide", async () => {
    await change("viewer", { reports: { rent: "hidden" } }, "viewer");
    await db.insert(propertyLeads).values({ propertyId: "mine", userId: "viewer" });
    await db.insert(companySettings).values({ companyId: "boss", copyAlerts: false });
    await tenant.post("/api/payments").send({ instalmentId: "mine-due", amount: "1000", paymentMethod: "cash" }).expect(201);
    expect(await told("Rent payment to check")).toEqual(["boss", "landlord"]);
  });
  it("only makes someone responsible for a property they have", async () => {
    await boss.put("/api/team/properties/other/lead").send({ userId: "officer" }).expect(409);
    await boss.put("/api/team/properties/foreign/lead").send({ userId: "officer" }).expect(404);
  });
  it("tells a landlord who looks after their property, by name only", async () => {
    await boss.put("/api/team/properties/mine/lead").send({ userId: "officer" }).expect(200);
    expect((await landlord.get("/api/properties/mine/contact").expect(200)).body).toEqual({ name: "Name officer" });
    expect((await landlord.get("/api/properties/other/contact").expect(200)).body).toEqual({ name: null });
    await landlord.get("/api/properties/foreign/contact").expect(404);
    await tenant.get("/api/properties/mine/contact").expect(404);
  });
  it("records who did what, in order, and can't be rewritten", async () => {
    await officer.post("/api/payments").send({ instalmentId: "mine-due", amount: "7000", paymentMethod: "cash", status: "completed" }).expect(201);
    await officer.post("/api/payments").send({ instalmentId: "mine-due", amount: "99999999", paymentMethod: "cash", status: "completed" }).expect(409);
    await boss.patch("/api/properties/mine").send({ name: "Palm House" }).expect(200);
    await pm.get("/api/properties").expect(200);
    const { rows } = (await boss.get("/api/team/activity").expect(200)).body;
    expect(rows.map((row: any) => [row.actorName, row.action, row.propertyName])).toEqual([["Name boss", "Changed a property's details", "Palm House"], ["Name officer", "Recorded a rent payment", "Palm House"]]);
    expect(rows[1].detail).toContain("₦7,000");
    // An answer, and a change to the team, say what or who they were about.
    await boss.post("/api/shortlets/money/mine-money/check").send({ approve: true }).expect(200);
    await boss.put("/api/team/properties/mine/lead").send({ userId: "officer" }).expect(200);
    const latest = (await boss.get("/api/team/activity").expect(200)).body.rows;
    expect(latest.slice(0, 2).map((row: any) => row.detail)).toEqual(["Name officer", "Approved · ₦40,000"]);
    expect((await boss.get("/api/team/activity?actorId=officer").expect(200)).body.rows).toHaveLength(1);
    expect((await boss.get("/api/team/activity?propertyId=other").expect(200)).body.rows).toEqual([]);
    await expect(pool.query("DELETE FROM activity_log")).rejects.toThrow(/cannot be changed/);
    await expect(pool.query("UPDATE activity_log SET detail = 'x'")).rejects.toThrow(/cannot be changed/);
  });
  it("shows what each person is carrying, and what nobody has", async () => {
    const { people, unassigned } = (await boss.get("/api/team/workload").expect(200)).body;
    expect(people.map((row: any) => row.id)).toEqual(["officer", "pm", "viewer"]);
    expect(people[0]).toMatchObject({ properties: 1, overdueCount: 1, overdueAmount: "500000.00", openRepairs: 1, leasesEnding: 1 });
    expect(unassigned).toEqual({ properties: 2, overdueCount: 1, overdueAmount: "500000.00", openRepairs: 1, leasesEnding: 1 });
  });
});

describe("messages", () => {
  const write = (client: Client, receiverId: string) => client.post("/api/messages").send({ receiverId, content: "Hello" });
  it("reach only people on someone's own properties, and they can write back", async () => {
    await write(officer, "t1").expect(201);
    await write(officer, "t2").expect(403);
    await write(officer, "landlord").expect(403);
    await write(pm, "landlord").expect(201);
    await write(pm, "landlord2").expect(403);
    await write(viewer, "t1").expect(403);
    await write(viewer, "boss").expect(201);
    await write(viewer, "pm").expect(201);
    await write(viewer, "rivalstaff").expect(403);
    await write(viewer, "rival").expect(403);
    await write(tenant, "officer").expect(201);
    await write(tenant, "viewer").expect(403);
    await write(landlord, "pm").expect(201);
    await write(landlord, "officer").expect(403);
    await write(boss, "officer").expect(201);
    await write(boss, "rivalstaff").expect(403);
    await write(officer, "fixer").expect(403);
    await db.insert(propertyStaffAssignments).values({ propertyId: "mine", staffId: "fixer", assignedBy: "boss" });
    await write(officer, "fixer").expect(201);
  });
  it("offers each person the right people to write to", async () => {
    const names = async (client: Client) => (await client.get("/api/contacts").expect(200)).body.map((row: any) => row.id).sort();
    expect(await names(officer)).toEqual(["boss", "pm", "t1", "viewer"]);
    expect(await names(pm)).toEqual(["boss", "landlord", "officer", "t1", "viewer"]);
    expect(await names(viewer)).toEqual(["boss", "officer", "pm"]);
    expect(await names(tenant)).toEqual(["boss"]);
    await boss.put("/api/team/properties/mine/lead").send({ userId: "officer" }).expect(200);
    expect(await names(tenant)).toEqual(["officer"]);
  });
});

it("can be migrated twice", async () => {
  await pool.query(readFileSync("migrations/0012_team_portfolios.sql", "utf8"));
  await officer.get("/api/properties/mine").expect(200);
});
