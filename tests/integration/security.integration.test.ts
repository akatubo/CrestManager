import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { getTableColumns, getTableName, is } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import { rm } from "node:fs/promises";
import path from "node:path";
import { db, pool } from "../../server/db";
import { hashPassword } from "../../server/auth";
import { createApp } from "../../server/index";
import * as schema from "../../shared/schema";

const sendMock = vi.hoisted(() => vi.fn());
vi.mock("../../server/mailer", () => ({ isEmailConfigured: () => true, deliverEmail: sendMock }));

const { users, properties, units, leases, payments } = schema;
const PASSWORD = "integration-password";
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]);
const HTML = Buffer.from("<script>alert(document.cookie)</script>");
const uploaded: string[] = [];
let app: Awaited<ReturnType<typeof createApp>>["app"];
let hash = "";

const email = (id: string) => `${id}@security.invalid`;
async function signIn(id: string, password = PASSWORD) {
  const client = request.agent(app);
  await client.post("/api/login").send({ email: email(id), password }).expect(200);
  return client;
}

beforeAll(async () => {
  hash = await hashPassword(PASSWORD);
  ({ app } = await createApp());
});
beforeEach(async () => {
  sendMock.mockReset().mockResolvedValue(undefined);
  await pool.query("TRUNCATE TABLE auth_throttle, session, users CASCADE");
  const person = (id: string, role: schema.User["role"], kycStatus: schema.User["kycStatus"] = "approved") =>
    ({ id, name: id, email: email(id), role, password: hash, kycStatus });
  await db.insert(users).values([
    person("owner", "landlord"), person("manager", "property_manager"), person("outsider", "property_manager"),
    person("tenant", "tenant"), person("newcomer", "tenant", "not_submitted"),
  ]);
  await db.insert(properties).values({ id: "p", name: "P", address: "A", region: "Lagos", ownerId: "owner", managerId: "manager" });
  await db.insert(units).values([
    { id: "u1", propertyId: "p", unitNumber: "1", type: "apartment", status: "occupied", currentTenantId: "tenant", rentAmount: "1000" },
    { id: "u2", propertyId: "p", unitNumber: "2", type: "apartment", status: "occupied", currentTenantId: "newcomer", rentAmount: "1000" },
  ]);
  await db.insert(leases).values({ id: "l1", propertyId: "p", unitId: "u1", tenantId: "tenant", startDate: new Date("2025-01-01"), rentAmount: "1000", status: "active" });
});
afterAll(async () => {
  await Promise.all(uploaded.map((name) => rm(path.join(process.cwd(), "uploads", name), { force: true })));
  await pool.end();
});

describe("identity documents", () => {
  it("are readable only by their owner and an entitled reviewer", async () => {
    const newcomer = await signIn("newcomer");
    const submitted = await newcomer.post("/api/kyc/submit").attach("file", PNG, "id.png").expect(200);
    expect(submitted.body.kycStatus).toBe("pending");
    expect(submitted.body).not.toHaveProperty("kycDocumentUrl");

    const url = "/api/kyc/newcomer/document";
    await request(app).get(url).expect(401);
    await (await signIn("outsider")).get(url).expect(404);
    await (await signIn("tenant")).get(url).expect(404);
    // The company checks tenants here, so the landlord doesn't see their ID.
    await (await signIn("owner")).get(url).expect(404);
    for (const viewer of [newcomer, await signIn("manager")]) {
      const res = await viewer.get(url).expect(200).expect("Content-Type", /image\/png/).expect("Cache-Control", /no-store/);
      expect(Buffer.compare(res.body, PNG)).toBe(0);
    }
    await newcomer.post("/api/kyc/submit").attach("file", PNG, "id.png").expect(409);
  });

  it("uploaded before private storage are not served as ordinary uploads", async () => {
    await db.update(users).set({ kycDocumentUrl: "/uploads/0123456789abcdef0123456789abcdef.png" });
    await (await signIn("outsider")).get("/uploads/0123456789abcdef0123456789abcdef.png").expect(404);
  });
});

describe("identity verification", () => {
  it("is enforced by the API, not just the screens", async () => {
    const newcomer = await signIn("newcomer");
    for (const url of ["/api/dashboard/stats", "/api/properties", "/api/payments", "/api/messages", "/api/KYC/pending"]) {
      await newcomer.get(url).expect(403);
    }
    await newcomer.post("/api/upload").attach("file", PNG, "a.png").expect(403);
    await newcomer.get("/api/user").expect(200);
    await newcomer.post("/api/kyc/submit").attach("file", PNG, "id.png").expect(200);
    await newcomer.get("/api/dashboard/stats").expect(403);
    await (await signIn("manager")).post("/api/kyc/newcomer/review").send({ approve: true }).expect(200);
    await newcomer.get("/api/dashboard/stats").expect(200);
  });
});

describe("uploads", () => {
  it("rejects files that are not images, whatever they claim to be", async () => {
    const manager = await signIn("manager");
    await manager.post("/api/upload").attach("file", HTML, { filename: "x.html", contentType: "image/png" }).expect(400);
    await manager.post("/api/upload").attach("file", Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), { filename: "x.svg", contentType: "image/svg+xml" }).expect(400);
    await (await signIn("newcomer")).post("/api/kyc/submit").attach("file", HTML, { filename: "x.png", contentType: "image/png" }).expect(400);
    await request(app).post("/api/upload").attach("file", PNG, "a.png").expect(401);
  });

  it("names files by their real type and requires sign-in to read them", async () => {
    const manager = await signIn("manager");
    const { body } = await manager.post("/api/upload").attach("file", PNG, { filename: "x.html", contentType: "text/html" }).expect(200);
    uploaded.push(body.filename);
    expect(body.path).toMatch(/^\/uploads\/[0-9a-f]{32}\.png$/);
    await request(app).get(body.path).expect(401);
    await manager.get(body.path).expect(200).expect("Content-Type", /image\/png/).expect("Content-Security-Policy", /sandbox/);
  });

  it("keeps photos sent with a maintenance request", async () => {
    const res = await (await signIn("tenant")).post("/api/maintenance")
      .field({ unitId: "u1", propertyId: "p", title: "Tap", description: "Leaks", category: "plumbing" })
      .attach("photos", PNG, "a.png").expect(201);
    expect(res.body.photos).toHaveLength(1);
    expect(res.body.photos[0]).toMatch(/^\/uploads\/[0-9a-f]{32}\.png$/);
    uploaded.push(path.basename(res.body.photos[0]));
  });
});

describe("payments", () => {
  const body = { unitId: "u1", period: "2025-03", amount: "1000", paymentMethod: "bank_transfer", reference: "T1" };

  it("tenants cannot choose the amount or hide a payment as demo data", async () => {
    const tenant = await signIn("tenant");
    await tenant.post("/api/payments").send({ ...body, amount: "1" }).expect(400);
    const { body: created } = await tenant.post("/api/payments")
      .send({ ...body, isDemo: true, paidAmount: "9", status: "completed", balanceAfter: "0" }).expect(201);
    expect(created).toMatchObject({ isDemo: false, status: "pending", paidAmount: null, balanceAfter: null, amount: "1000.00" });
    const manager = await signIn("manager");
    await manager.patch(`/api/payments/${created.id}`).send({ status: "completed" }).expect(200);
    const summary = await manager.get("/api/financial-summary?period=2025-03").expect(200);
    expect(summary.body.totals).toMatchObject({ collectedRent: 1000, outstandingBalance: 0 });
  });

  it("only one of two simultaneous decisions wins", async () => {
    await db.insert(payments).values({ id: "pay", tenantId: "tenant", unitId: "u1", leaseId: "l1", amount: "1000", paymentMethod: "cash", period: "2025-04" });
    const [manager, owner] = [await signIn("manager"), await signIn("owner")];
    const statuses = (await Promise.all([
      manager.patch("/api/payments/pay").send({ status: "completed" }),
      owner.patch("/api/payments/pay").send({ status: "failed" }),
    ])).map((res) => res.status).sort();
    expect(statuses).toEqual([200, 409]);
  });
});

describe("accounts", () => {
  it("treats emails as case-insensitive", async () => {
    await request(app).post("/api/login").send({ email: " MANAGER@Security.invalid ", password: PASSWORD }).expect(200);
    await request(app).post("/api/register").send({ name: "Copy", email: "MANAGER@security.invalid", password: "long-enough" }).expect(400);
    await expect(db.insert(users).values({ name: "x", email: "Manager@security.invalid", role: "tenant", password: "x" })).rejects.toThrow();
  });

  it("limits password guesses, including parallel ones, without affecting other accounts", async () => {
    const guess = () => request(app).post("/api/login").send({ email: email("manager"), password: "wrong" }).then((r) => r.status);
    const statuses = await Promise.all(Array.from({ length: 14 }, guess));
    expect(statuses.filter((status) => status === 400)).toHaveLength(10);
    expect(statuses.filter((status) => status === 429)).toHaveLength(4);
    await request(app).post("/api/login").send({ email: email("manager"), password: PASSWORD }).expect(429).expect("Retry-After", /\d+/);
    await signIn("owner");
  });

  it("resets a password once, ends old sessions, and reveals nothing about unknown emails", async () => {
    const existing = await signIn("manager");
    const known = await request(app).post("/api/forgot-password").send({ email: email("manager").toUpperCase() }).expect(200);
    const unknown = await request(app).post("/api/forgot-password").send({ email: "nobody@security.invalid" }).expect(200);
    expect(unknown.body).toEqual(known.body);
    expect(sendMock).toHaveBeenCalledTimes(1);

    const token = /#token=([0-9a-f]{64})/.exec(sendMock.mock.calls[0][0].text)![1];
    const { rows } = await pool.query("SELECT token_hash FROM password_reset_tokens");
    expect(rows).toHaveLength(1);
    expect(rows[0].token_hash).not.toBe(token);

    await request(app).post("/api/reset-password").send({ token, password: "short" }).expect(400);
    const attempts = await Promise.all([1, 2].map((n) =>
      request(app).post("/api/reset-password").send({ token, password: `brand-new-password-${n}` }).then((r) => r.status)));
    expect(attempts.sort()).toEqual([200, 400]);
    await existing.get("/api/user").expect(401);
    await request(app).post("/api/login").send({ email: email("manager"), password: PASSWORD }).expect(400);
  });

  it("rejects an expired reset link", async () => {
    await request(app).post("/api/forgot-password").send({ email: email("manager") }).expect(200);
    const token = /#token=([0-9a-f]{64})/.exec(sendMock.mock.calls[0][0].text)![1];
    await pool.query("UPDATE password_reset_tokens SET expires_at = NOW() - INTERVAL '1 minute'");
    await request(app).post("/api/reset-password").send({ token, password: "brand-new-password" }).expect(400);
    await signIn("manager");
  });

  it("changing a password signs out other devices but not this one", async () => {
    const [here, elsewhere] = [await signIn("manager"), await signIn("manager")];
    await here.patch("/api/user/password").send({ currentPassword: PASSWORD, newPassword: "brand-new-password" }).expect(200);
    await here.get("/api/user").expect(200);
    await elsewhere.get("/api/user").expect(401);
  });
});

describe("operations", () => {
  it("reports health and hides internal error details", async () => {
    await request(app).get("/api/health").expect(200, { status: "ok" });
    const res = await (await signIn("manager")).post("/api/properties/p/units")
      .send({ unitNumber: "\u0000", type: "house", rentAmount: "1" }).expect(500); // PostgreSQL text can't hold NUL
    expect(res.body).toEqual({ message: "Internal Server Error" });
  });

  it("has a migration for every column the application uses", async () => {
    const { rows } = await pool.query<{ name: string }>(
      "SELECT table_name || '.' || column_name AS name FROM information_schema.columns WHERE table_schema = current_schema()",
    );
    const actual = new Set(rows.map((row) => row.name));
    const expected = Object.values(schema)
      .filter((value): value is PgTable => is(value, PgTable))
      .flatMap((table) => Object.values(getTableColumns(table)).map((column) => `${getTableName(table)}.${column.name}`));
    expect(expected.length).toBeGreaterThan(100);
    expect(expected.filter((name) => !actual.has(name))).toEqual([]);
  });
});

describe("staying signed in", () => {
  const DAY = 24 * 60 * 60 * 1000;
  const expires = async () => (await pool.query("SELECT expire FROM session")).rows.map((row) => row.expire.getTime());
  const near = (actual: number, days: number) => expect(Math.abs(actual - Date.now() - days * DAY)).toBeLessThan(60_000);

  it("lasts a day, or 30 days only when asked, and using the app doesn't extend it", async () => {
    for (const [remember, days] of [[undefined, 1], ["true", 1], [true, 30]] as const) {
      await pool.query("TRUNCATE session");
      const client = request.agent(app);
      const res = await client.post("/api/login").send({ email: email("tenant"), password: PASSWORD, remember }).expect(200);
      near(Date.parse(/Expires=([^;]+)/.exec(res.headers["set-cookie"][0])![1]), days);
      const [before] = await expires();
      near(before, days);
      await new Promise((resolve) => setTimeout(resolve, 1100));
      await client.get("/api/user").expect(200);
      expect(await expires()).toEqual([before]);
    }
  });

  it("ends as soon as the person signs out", async () => {
    const client = request.agent(app);
    await client.post("/api/login").send({ email: email("tenant"), password: PASSWORD, remember: true }).expect(200);
    await client.post("/api/logout").expect(200);
    await client.get("/api/user").expect(401);
  });
});
