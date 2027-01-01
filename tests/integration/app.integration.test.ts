import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { readFileSync } from "node:fs";
import { createECDH, randomBytes } from "node:crypto";
import { generateRequestDetails, generateVAPIDKeys, sendNotification } from "web-push";
import { db, pool } from "../../server/db";
import { hashPassword } from "../../server/auth";
import { createApp } from "../../server/index";
import { isPushService } from "../../server/push";
import { reminderStage, sendRentReminders } from "../../server/reminders";
import { addMonths, lagosDate } from "../../shared/rent";
import { notifications, properties, pushSubscriptions, units, users, type User } from "../../shared/schema";

vi.mock("../../server/mailer", () => ({ isEmailConfigured: () => true, deliverEmail: vi.fn().mockResolvedValue(undefined) }));
vi.mock("web-push", async (original) => ({ ...(await original<object>()), sendNotification: vi.fn() }));
const send = vi.mocked(sendNotification);

const PASSWORD = "integration-password";
const ENV = { VAPID_PUBLIC_KEY: "public", VAPID_PRIVATE_KEY: "private", VAPID_SUBJECT: "mailto:a@b.invalid", CRON_SECRET: "cron-secret" };
let app: Awaited<ReturnType<typeof createApp>>["app"];
let hash = "";
type Client = Awaited<ReturnType<typeof signIn>>;
let manager: Client, landlord: Client, tenant: Client;

async function signIn(id: string) {
  const client = request.agent(app);
  await client.post("/api/login").send({ email: `${id}@app.invalid`, password: PASSWORD }).expect(200);
  return client;
}
const device = (name: string) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) } });
const register = (client: Client, name: string) => client.post("/api/push/subscriptions").send(device(name)).expect(204);
const inbox = async (userId: string) => (await db.select().from(notifications)).filter((row) => row.userId === userId).map((row) => row.title);
const plusDays = (date: string, days: number) => new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);
const today = lagosDate();

async function lease(startDate: string, over: Record<string, unknown> = {}) {
  await manager.post("/api/leases").send({
    propertyId: "p", unitId: "u", tenantId: "tenant", startDate, endDate: addMonths(startDate, 12),
    rentAmount: "1000000", rentFrequency: "annual", status: "active", ...over,
  }).expect(201);
  return (await manager.get("/api/rent-schedule").expect(200)).body;
}

beforeAll(async () => {
  hash = await hashPassword(PASSWORD);
  ({ app } = await createApp());
});
beforeEach(async () => {
  Object.entries(ENV).forEach(([key, value]) => vi.stubEnv(key, value));
  send.mockReset().mockResolvedValue({ statusCode: 201, body: "", headers: {} });
  await pool.query("TRUNCATE TABLE auth_throttle, session, users, rent_reminders CASCADE");
  const person = (id: string, role: User["role"]) => ({ id, name: `Name-${id}`, email: `${id}@app.invalid`, role, password: hash, kycStatus: "approved" as const, invitedBy: role === "tenant" ? "manager" : null });
  await db.insert(users).values([person("landlord", "landlord"), person("manager", "property_manager"), person("tenant", "tenant")]);
  await db.insert(properties).values({ id: "p", name: "Palm", address: "A", region: "Lagos", ownerId: "landlord", managerId: "manager" });
  await db.insert(units).values({ id: "u", propertyId: "p", unitNumber: "1", type: "apartment", rentAmount: "1000000" });
  [manager, landlord, tenant] = await Promise.all(["manager", "landlord", "tenant"].map(signIn));
});
afterEach(() => vi.unstubAllEnvs());
afterAll(() => pool.end());

describe("phone notifications", () => {
  it("only accept addresses of real push services", async () => {
    for (const good of ["https://fcm.googleapis.com/fcm/send/x", "https://web.push.apple.com/x", "https://wns2-par02p.notify.windows.com/w/?token=x", "https://updates.push.services.mozilla.com/wpush/v2/x"]) {
      expect(isPushService(good), good).toBe(true);
    }
    for (const bad of ["http://fcm.googleapis.com/x", "https://fcm.googleapis.com:8443/x", "https://fcm.googleapis.com.evil.test/x", "https://evilpush.apple.com/x", "https://a@web.push.apple.com/x", "https://169.254.169.254/", "https://localhost/", "nonsense"]) {
      expect(isPushService(bad), bad).toBe(false);
    }
    await tenant.post("/api/push/subscriptions").send({ ...device("x"), endpoint: "https://internal.test/" }).expect(400);
    await request(app).post("/api/push/subscriptions").send(device("x")).expect(401);
    await request(app).get("/api/push/key").expect(401);
  });

  it("send the title only, to that person's devices", async () => {
    await register(landlord, "phone");
    await register(landlord, "laptop");
    await register(tenant, "other");
    await manager.post("/api/expenses").send({ propertyId: "p", category: "maintenance", description: "Secret pump", amount: "20000", expenseDate: today }).expect(201);
    expect(send.mock.calls.map(([to]) => to.endpoint.split("/").pop()).sort()).toEqual(["laptop", "phone"]);
    const payload = JSON.parse(String(send.mock.calls[0][1]));
    expect(payload).toEqual({ id: expect.any(String), title: "Expense needs your approval" });
  });

  it("are encrypted for the device by the real library", async () => {
    const keys = { p256dh: createECDH("prime256v1").generateKeys("base64url"), auth: randomBytes(16).toString("base64url") };
    const { publicKey, privateKey } = generateVAPIDKeys();
    Object.entries({ VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey }).forEach(([key, value]) => vi.stubEnv(key, value));
    await landlord.post("/api/push/subscriptions").send({ endpoint: device("real").endpoint, keys }).expect(204);
    await manager.post("/api/expenses").send({ propertyId: "p", category: "maintenance", description: "Pump", amount: "1", expenseDate: today }).expect(201);
    const details = generateRequestDetails(...send.mock.calls[0]);
    expect(details).toMatchObject({ method: "POST", endpoint: device("real").endpoint, headers: { "Content-Encoding": "aes128gcm", Authorization: expect.stringMatching(/^vapid t=/) } });
    expect(details.body.toString("latin1")).not.toContain("approval");
  });

  it("never break the action, and forget devices that are gone", async () => {
    await register(landlord, "gone");
    await register(landlord, "flaky");
    send.mockImplementation(async (to) => { throw Object.assign(new Error("no"), { statusCode: to.endpoint.endsWith("gone") ? 410 : 500 }); });
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await manager.post("/api/expenses").send({ propertyId: "p", category: "maintenance", description: "Pump", amount: "1", expenseDate: today }).expect(201);
    quiet.mockRestore();
    expect((await db.select().from(pushSubscriptions)).map((row) => row.endpoint)).toEqual([device("flaky").endpoint]);
    expect(await inbox("landlord")).toEqual(["Expense needs your approval"]);
  });

  it("follow whoever is signed in on the device, and stop when they sign out", async () => {
    await register(tenant, "shared");
    await register(manager, "shared");
    await tenant.delete("/api/push/subscriptions").send({ endpoint: device("shared").endpoint }).expect(204);
    expect(await db.select().from(pushSubscriptions)).toMatchObject([{ userId: "manager" }]);
    await manager.delete("/api/push/subscriptions").send({ endpoint: device("shared").endpoint }).expect(204);
    expect(await db.select().from(pushSubscriptions)).toEqual([]);
  });

  it("keep ten devices each, and are off without keys", async () => {
    for (let i = 0; i < 12; i++) await register(tenant, `d${i}`);
    const kept = (await db.select().from(pushSubscriptions)).map((row) => row.endpoint);
    expect(kept).toHaveLength(10);
    expect(kept).toContain(device("d11").endpoint);
    expect((await tenant.get("/api/push/key").expect(200)).body).toEqual({ publicKey: "public" });
    vi.stubEnv("VAPID_PRIVATE_KEY", "");
    expect((await tenant.get("/api/push/key").expect(200)).body).toEqual({ publicKey: null });
  });
});

describe("rent payments", () => {
  it("tell managers and landlords what to check, and tenants the answer", async () => {
    const [due] = await lease(today);
    const pay = (client: Client, over = {}) => client.post("/api/payments").send({ instalmentId: due.instalmentId, amount: "400000", paymentMethod: "bank_transfer", reference: "R", ...over }).expect(201);
    const { body } = await pay(tenant);
    expect(await inbox("manager")).toEqual(["Rent payment to check"]);
    expect(await inbox("landlord")).toEqual(["Rent payment to check"]);
    await manager.patch(`/api/payments/${body.id}`).send({ status: "completed" }).expect(200);
    const second = await pay(tenant);
    await landlord.patch(`/api/payments/${second.body.id}`).send({ status: "failed" }).expect(200);
    await pay(manager, { status: "completed" });
    expect((await inbox("tenant")).sort()).toEqual(["Rent payment confirmed", "Rent payment confirmed", "Rent payment not accepted", "You have a new lease"]);
  });
});

describe("rent reminders", () => {
  it("cover the week before, the day, and the week after", () => {
    const stages = [8, 7, 1, 0, -1, -7, -8].map((days) => reminderStage(plusDays("2026-03-01", days), "2026-03-01"));
    expect(stages).toEqual([null, "soon", "soon", "today", "overdue", "overdue", null]);
  });

  it("are sent once each, even when two runs overlap", async () => {
    await lease(today);
    const runs = await Promise.all([sendRentReminders(plusDays(today, -7)), sendRentReminders(plusDays(today, -7))]);
    expect(runs.map((run) => run.sent).sort()).toEqual([0, 1]);
    expect(await sendRentReminders(plusDays(today, -2))).toEqual({ sent: 0, failed: 0 });
    expect(await sendRentReminders(today)).toEqual({ sent: 1, failed: 0 });
    expect(await inbox("tenant")).toEqual(["You have a new lease", "Rent due soon", "Rent due today"]);
    expect(await inbox("manager")).toEqual([]);
  });

  it("tell the manager when rent is overdue, but not while a payment is being checked", async () => {
    const [due] = await lease(plusDays(today, -3));
    const { body } = await tenant.post("/api/payments").send({ instalmentId: due.instalmentId, amount: "1000000", paymentMethod: "cash", reference: "R" }).expect(201);
    expect((await sendRentReminders()).sent).toBe(0);
    await manager.patch(`/api/payments/${body.id}`).send({ status: "failed" }).expect(200);
    expect((await sendRentReminders()).sent).toBe(1);
    expect(await inbox("tenant")).toContain("Rent overdue");
    expect(await inbox("manager")).toContain("Tenant rent overdue");
  });

  it("include next month's rent on a monthly lease", async () => {
    await lease("2026-01-01", { endDate: undefined, rentFrequency: undefined });
    const month = today.slice(0, 7);
    const nextMonth = addMonths(`${month}-01`, 1);
    await sendRentReminders(plusDays(nextMonth, -5));
    expect(await inbox("tenant")).toContain("Rent due soon");
  });

  it("can only be started with the secret", async () => {
    await request(app).get("/api/cron/rent-reminders").expect(401);
    await manager.get("/api/cron/rent-reminders").expect(401);
    await request(app).get("/api/cron/rent-reminders").set("Authorization", "Bearer cron-secret").expect(200, { sent: 0, failed: 0 });
    vi.stubEnv("CRON_SECRET", "");
    await request(app).get("/api/cron/rent-reminders").set("Authorization", "Bearer ").expect(401);
  });

  it("have a migration that can run twice", async () => {
    const migration = readFileSync("migrations/0008_installable_app.sql", "utf8");
    await pool.query(migration);
    await pool.query(migration);
  });
});
