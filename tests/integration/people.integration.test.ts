import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { eq } from "drizzle-orm";
import { db, pool } from "../../server/db";
import { hashPassword } from "../../server/auth";
import { createApp } from "../../server/index";
import { sendRentReminders } from "../../server/reminders";
import { codeFor } from "../../server/two-factor";
import { addDays, lagosDate } from "../../shared/rent";
import { ROLE_DEFAULTS } from "../../shared/team";
import { leases, maintenanceRequests, notifications, properties, propertyLeads, propertyStaffAssignments, rentInstalments, teamAssignments, teamMembers, twoFactor, units, users, type User } from "../../shared/schema";

const { sendMock } = vi.hoisted(() => ({ sendMock: vi.fn() }));
vi.mock("../../server/mailer", () => ({ isEmailConfigured: () => true, deliverEmail: sendMock }));

const PASSWORD = "integration-password", today = lagosDate(), day = (n: number) => addDays(today, n), at = (date: string) => new Date(`${date}T00:00:00Z`);
let app: Awaited<ReturnType<typeof createApp>>["app"], hash = "";
const email = (id: string) => `${id}@people.invalid`;
async function signIn(id: string) {
  const client = request.agent(app);
  await client.post("/api/login").send({ email: email(id), password: PASSWORD }).expect(200);
  return client;
}
const person = (id: string, role: User["role"], invitedBy?: string) => ({ id, name: `Name ${id}`, email: email(id), role, password: hash, kycStatus: "approved" as const, invitedBy });
const mailTo = (id: string) => sendMock.mock.calls.map(([message]) => message).filter((message) => message.to === email(id));

beforeAll(async () => { hash = await hashPassword(PASSWORD); ({ app } = await createApp()); });
beforeEach(async () => {
  sendMock.mockReset().mockResolvedValue(undefined);
  await pool.query("TRUNCATE TABLE auth_throttle, session, rent_reminders, users CASCADE");
  await db.insert(users).values([
    person("boss", "property_manager"), person("rival", "property_manager"), person("landlord", "landlord"), person("owner2", "landlord"), person("officer", "portfolio_staff"), person("fixer", "maintenance_staff"),
    person("living", "tenant", "boss"), person("waiting", "tenant", "boss"), person("moved", "tenant"), person("theirs", "tenant", "rival"),
  ]);
  const property = (id: string, managerId: string, ownerId: string) => ({ id, name: `House ${id}`, address: "1 Palm Road", region: "Lagos", ownerId, managerId });
  await db.insert(properties).values([property("mine", "boss", "landlord"), property("other", "boss", "landlord"), property("foreign", "rival", "owner2")]);
  const unit = (id: string, propertyId: string, tenant?: string) => ({ id, propertyId, unitNumber: id.toUpperCase(), type: "apartment" as const, rentAmount: "100000", status: tenant ? "occupied" as const : "vacant" as const, currentTenantId: tenant });
  await db.insert(units).values([unit("a1", "mine", "living"), unit("a2", "mine"), unit("a3", "mine"), unit("o1", "other"), unit("f1", "foreign", "theirs")]);
  await db.insert(leases).values([
    { id: "now", unitId: "a1", tenantId: "living", propertyId: "mine", status: "active", startDate: at(day(-30)), endDate: at(day(60)), rentAmount: "100000", rentFrequency: "annual" },
    { id: "past", unitId: "a2", tenantId: "moved", propertyId: "mine", status: "expired", startDate: at(day(-400)), endDate: at(day(-30)), rentAmount: "100000", rentFrequency: "annual" },
  ]);
  await db.insert(teamMembers).values({ userId: "officer", companyId: "boss", role: "officer", confirmLimit: "0", ...ROLE_DEFAULTS.officer, permissions: { ...ROLE_DEFAULTS.officer.permissions, leases: true, message_landlords: true } });
  await db.insert(teamAssignments).values({ userId: "officer", propertyId: "other" });
});
afterAll(() => pool.end());

const lease = (tenantId: string, unitId: string, propertyId = "mine") => ({ tenantId, unitId, propertyId, startDate: today, endDate: day(364), status: "active", rentFrequency: "annual", rentAmount: "1200000", depositAmount: "100000" });

describe("giving an existing tenant a unit", () => {
  it("lists people without a unit, but never another company's", async () => {
    const ids = async (id: string) => (await (await signIn(id)).get("/api/tenants").expect(200)).body.map((row: any) => row.id).sort();
    expect(await ids("boss")).toEqual(["living", "moved", "waiting"]);
    expect(await ids("landlord")).toEqual(["living", "moved"]);
    expect(await ids("rival")).toEqual(["theirs"]);
    // Nobody has lived at the one property this officer looks after.
    expect(await ids("officer")).toEqual([]);
  });

  it("starts the lease, sets up the rent and tells the tenant", async () => {
    const boss = await signIn("boss");
    await boss.post("/api/leases").send(lease("waiting", "a2")).expect(201);
    await boss.post("/api/leases").send(lease("moved", "a3")).expect(201);
    const rent = (await boss.get("/api/rent-schedule").expect(200)).body.filter((row: any) => row.tenantId === "waiting");
    expect(rent).toMatchObject([{ unitId: "a2", dueDate: today, amount: "1200000.00" }]);
    expect((await db.select().from(notifications).where(eq(notifications.userId, "waiting"))).map((row) => row.title)).toEqual(["You have a new lease"]);
  });

  it("can add a second unit, and shows the tenant their newest", async () => {
    await (await signIn("boss")).post("/api/leases").send(lease("living", "a2")).expect(201);
    const { body } = await (await signIn("living")).get("/api/dashboard/stats").expect(200);
    expect([body.unit.id, body.activeLease.unitId]).toEqual(["a2", "a2"]);
  });

  it("refuses someone this person can't see", async () => {
    await (await signIn("boss")).post("/api/leases").send(lease("theirs", "a2")).expect(400);
    await (await signIn("rival")).post("/api/leases").send({ ...lease("waiting", "f1", "foreign"), status: "draft" }).expect(400);
    await (await signIn("officer")).post("/api/leases").send(lease("waiting", "o1", "other")).expect(400);
    expect((await db.select().from(leases)).length).toBe(2);
  });
});

describe("alert switches", () => {
  const repair = async () => (await signIn("living")).post("/api/maintenance").send({ unitId: "a1", propertyId: "mine", title: "Tap", description: "Leaks", category: "plumbing", priority: "low" }).expect(201);
  const listed = async () => (await db.select().from(notifications).where(eq(notifications.userId, "landlord"))).length;

  it("emails a landlord, and nobody else", async () => {
    await repair();
    expect(mailTo("landlord")).toMatchObject([{ subject: "New Maintenance Request", text: expect.stringContaining("Tap") }]);
    expect(sendMock).toHaveBeenCalledTimes(1);
  });

  it("stops what is turned off, but still lists it in the app", async () => {
    const landlord = await signIn("landlord");
    await landlord.patch("/api/user").send({ maintenanceAlerts: false }).expect(200);
    await repair();
    expect([mailTo("landlord").length, await listed()]).toEqual([0, 1]);
    await landlord.patch("/api/user").send({ maintenanceAlerts: true, emailNotifications: false }).expect(200);
    await repair();
    expect([mailTo("landlord").length, await listed()]).toEqual([0, 2]);
  });

  it("tells the landlord once when rent becomes overdue, unless rent alerts are off", async () => {
    await db.insert(rentInstalments).values({ id: "due", leaseId: "now", sequence: 1, dueDate: day(-1), periodEnd: day(60), amount: "500000" });
    await db.update(users).set({ paymentReminders: false }).where(eq(users.id, "landlord"));
    await sendRentReminders();
    await sendRentReminders();
    expect([mailTo("landlord").length, await listed()]).toEqual([0, 1]);
    await pool.query("TRUNCATE rent_reminders");
    await db.update(users).set({ paymentReminders: true }).where(eq(users.id, "landlord"));
    await sendRentReminders();
    expect(mailTo("landlord")).toMatchObject([{ subject: "Tenant rent overdue" }]);
  });

  it("saves the repair even when the email can't be sent", async () => {
    sendMock.mockRejectedValue(new Error("down"));
    await repair();
    expect(await listed()).toBe(1);
  });
});

describe("who people can reach", () => {
  it("lets a landlord write to whoever looks after their properties, and read the answer", async () => {
    await db.insert(propertyLeads).values({ propertyId: "other", userId: "officer" });
    const landlord = await signIn("landlord");
    expect((await landlord.get("/api/contacts").expect(200)).body.map((row: any) => row.id).sort()).toEqual(["boss", "officer"]);
    for (const receiverId of ["boss", "officer"]) await landlord.post("/api/messages").send({ receiverId, subject: "Hello", content: "Hi" }).expect(201);
    await landlord.post("/api/messages").send({ receiverId: "rival", subject: "Hello", content: "Hi" }).expect(403);
  });

  it("gives a repair worker the address of their own jobs only", async () => {
    await db.insert(propertyStaffAssignments).values({ propertyId: "mine", staffId: "fixer" });
    const job = (id: string, assignedTo?: string) => ({ id, unitId: "a1", propertyId: "mine", requestedBy: "living", title: id, description: "x", category: "plumbing", assignedTo });
    await db.insert(maintenanceRequests).values([job("given", "fixer"), job("not-given")]);
    expect((await (await signIn("fixer")).get("/api/maintenance").expect(200)).body).toMatchObject([{ id: "given", propertyName: "House mine", propertyAddress: "1 Palm Road, Lagos", unitNumber: "A1" }]);
  });
});

describe("two-step sign-in", () => {
  const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const decode = (key: string) => Buffer.from((Array.from(key, (letter) => ALPHABET.indexOf(letter).toString(2).padStart(5, "0")).join("").match(/.{8}/g) ?? []).map((bits) => parseInt(bits, 2)));
  const step = () => Math.floor(Date.now() / 30_000);
  const login = (extra = {}) => request(app).post("/api/login").send({ email: email("boss"), password: PASSWORD, ...extra });
  async function turnOn() {
    const boss = await signIn("boss");
    const { body } = await boss.post("/api/two-factor/setup").send({ password: PASSWORD }).expect(200);
    const secret = decode(body.key), used = step();
    const done = await boss.post("/api/two-factor/confirm").send({ code: codeFor(secret, used) }).expect(200);
    return { boss, secret, used, recovery: done.body.recoveryCodes as string[], setup: body };
  }

  it("makes the codes the standard describes", () => {
    // RFC 6238, appendix B, last six digits.
    const secret = Buffer.from("12345678901234567890");
    expect([59, 1111111109, 20000000000].map((time) => codeFor(secret, Math.floor(time / 30)))).toEqual(["287082", "081804", "353130"]);
  });

  it("needs the password to set up, and a right code before it counts", async () => {
    const boss = await signIn("boss");
    await boss.post("/api/two-factor/setup").send({ password: "wrong" }).expect(400);
    const { body } = await boss.post("/api/two-factor/setup").send({ password: PASSWORD }).expect(200);
    expect(body.link).toContain(`secret=${body.key}`);
    const wrong = String((Number(codeFor(decode(body.key), step())) + 1) % 1_000_000).padStart(6, "0");
    await boss.post("/api/two-factor/confirm").send({ code: wrong }).expect(400);
    expect((await login().expect(200)).body.id).toBe("boss");
    expect((await boss.get("/api/two-factor").expect(200)).body).toEqual({ on: false, recoveryCodesLeft: 0 });
  });

  it("signs nobody in on the password alone, and takes each code once", async () => {
    const { secret, used } = await turnOn();
    const half = request.agent(app);
    expect((await half.post("/api/login").send({ email: email("boss"), password: PASSWORD }).expect(200)).body).toEqual({ needsCode: true });
    await half.get("/api/user").expect(401);
    await login({ code: codeFor(secret, used) }).expect(400); // already used to turn it on
    const next = codeFor(secret, used + 1);
    const tries = await Promise.all([login({ code: next }), login({ code: next })]);
    expect(tries.map((answer) => answer.status).sort()).toEqual([200, 400]);
    expect(tries.find((answer) => answer.status === 200)!.body.id).toBe("boss");
    await request(app).post("/api/login").send({ email: email("boss"), password: "wrong", code: next }).expect(400).expect(({ body }) => expect(body.needsCode).toBeUndefined());
  });

  it("takes each recovery code once", async () => {
    const { recovery } = await turnOn();
    expect(new Set(recovery).size).toBe(8);
    await login({ code: recovery[0].toUpperCase() }).expect(200);
    await login({ code: recovery[0] }).expect(400);
    const client = request.agent(app);
    await client.post("/api/login").send({ email: email("boss"), password: PASSWORD, code: recovery[1] }).expect(200);
    expect((await client.get("/api/two-factor").expect(200)).body).toEqual({ on: true, recoveryCodesLeft: 6 });
  });

  it("keeps the key and recovery codes unreadable in the database", async () => {
    const { secret, recovery, setup } = await turnOn();
    const stored = JSON.stringify(await db.select().from(twoFactor));
    for (const private_ of [setup.key, secret.toString("base64"), secret.toString("hex"), recovery[0], recovery[0].replace("-", "")]) expect(stored).not.toContain(private_);
  });

  it("signs out other devices, and can't be restarted or turned off without a code", async () => {
    const elsewhere = await signIn("boss");
    const { boss, recovery } = await turnOn();
    await elsewhere.get("/api/user").expect(401);
    await boss.post("/api/two-factor/setup").send({ password: PASSWORD }).expect(409);
    await boss.post("/api/two-factor/off").send({ password: PASSWORD, code: "nope" }).expect(400);
    await boss.post("/api/two-factor/off").send({ password: "wrong", code: recovery[0] }).expect(400);
    await boss.post("/api/two-factor/off").send({ password: PASSWORD, code: recovery[0] }).expect(200);
    expect((await login().expect(200)).body.id).toBe("boss");
  });

  it("limits guesses for the account", async () => {
    await turnOn();
    const answers = [];
    for (let i = 0; i < 11; i++) answers.push((await request(app).post("/api/login").set("X-Forwarded-For", `10.0.0.${i}`).send({ email: email("boss"), password: PASSWORD, code: "zzzz" })).status);
    expect(answers.slice(0, 10)).toEqual(Array(10).fill(400));
    expect(answers[10]).toBe(429);
  });

  it("belongs to the staff member, not their company", async () => {
    const officer = await signIn("officer");
    await officer.post("/api/two-factor/setup").send({ password: PASSWORD }).expect(200);
    expect((await db.select().from(twoFactor)).map((row) => row.userId)).toEqual(["officer"]);
  });
});
