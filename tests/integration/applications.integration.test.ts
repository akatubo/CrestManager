import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
import request from "supertest";
import { eq, sql } from "drizzle-orm";
import { db, pool } from "../../server/db";
import { hashPassword } from "../../server/auth";
import { createApp } from "../../server/index";
import { tokenFor } from "../../server/applications";
import { sameName, unfinished } from "../../shared/application";
import { addDays, lagosDate } from "../../shared/rent";
import { activityLog, applicationChecks, applicationFiles, leases, notifications, properties, rentInstalments, tenantApplications, units, users, type User } from "../../shared/schema";

const mail = vi.hoisted(() => vi.fn());
vi.mock("../../server/mailer", () => ({ isEmailConfigured: () => true, deliverEmail: mail }));

const PASSWORD = "integration-password", PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40)]), PDF = Buffer.from("%PDF-1.7\n%test");
let app: Awaited<ReturnType<typeof createApp>>["app"], hash = "";
const signInWith = async (email: string, password: string) => { const client = request.agent(app); await client.post("/api/login").send({ email, password }).expect(200); return client; };
const signIn = (id: string) => signInWith(`${id}@apply.invalid`, PASSWORD);
type Client = Awaited<ReturnType<typeof signIn>>;
let manager: Client, landlord: Client, outsider: Client;
const today = lagosDate(), EMAIL = "ada@apply.invalid";

const invite = (over: object = {}, client = manager) => client.post("/api/applications").send({ name: "Ada Obi", email: EMAIL, phone: "0803 000 0000", unitId: "u", leaseStart: today, leaseEnd: addDays(today, 364), rentAmount: "1200000", depositAmount: "100000", rentFrequency: "annual", ...over });
const lastMail = () => mail.mock.calls.at(-1)![0] as { to: string; subject: string; text: string };
const tokenIn = (text: string) => text.match(/#token=(\S+)/)![1];
/** The applicant, holding the link from their email. */
function holder(token: string) {
  const call = (method: "get" | "post" | "put" | "delete", path = "") => request(app)[method](`/api/apply${path}`).set("x-application", token);
  return { token, get: () => call("get"), save: (body: object) => call("put").send(body), post: (path: string, body: object = {}) => call("post", path).send(body), remove: (id: string) => call("delete", `/files/${id}`),
    upload: (kind: string, data = PNG, filename = "x.png") => call("post", "/files").field("kind", kind).attach("file", data, filename) };
}
async function invited(over: object = {}) { const { body } = await invite(over).expect(201); return { id: body.id as string, ada: holder(tokenIn(lastMail().text)) }; }
const ANSWERS = {
  about: { fullName: "Ada Ngozi Obi", dateOfBirth: "1990-05-01", phone: "0803 000 0000", address: "3 Old Road" },
  work: { kind: "employed", employer: "Acme", jobTitle: "Analyst", address: "1 Office Way", contactName: "Bisi", contactPhone: "0803 111 1111", contactEmail: "" },
  guarantor: { name: "Chidi Obi", relationship: "Brother", phone: "0803 222 2222", email: "", address: "5 Far Road", agreed: true },
};
async function filled(over: object = {}) {
  const made = await invited(over);
  await made.ada.post("/consent", { agree: true }).expect(200);
  await made.ada.save(ANSWERS).expect(200);
  return made;
}
async function submitted(over: object = {}) {
  const made = await filled(over);
  await made.ada.upload("id_front").expect(200);
  await made.ada.upload("selfie").expect(200);
  await made.ada.post("/submit").expect(200);
  return made;
}
const contact = { spokeTo: "Bisi, HR", contact: "0700 000 0000", source: "website", date: today };
const check = (id: string, kind: string, over: object = {}, client = manager) => client.post(`/api/applications/${id}/checks`).send({ kind, passed: true, ...(kind === "identity" ? {} : { contact }), ...over });
async function checked() { const made = await submitted(); for (const kind of ["identity", "work", "guarantor"]) await check(made.id, kind).expect(200); return made; }
const row = async (id: string) => (await db.select().from(tenantApplications).where(eq(tenantApplications.id, id)))[0];
const cron = () => request(app).get("/api/cron/rent-reminders").set("Authorization", "Bearer cron-secret").expect(200);
const told = async () => (await db.select().from(notifications)).map((item) => `${item.userId}: ${item.title}`).sort();

beforeAll(async () => {
  hash = await hashPassword(PASSWORD);
  process.env.CRON_SECRET = "cron-secret"; process.env.APP_URL = "https://app.example";
  ({ app } = await createApp());
});
beforeEach(async () => {
  mail.mockReset().mockResolvedValue(undefined);
  await pool.query("TRUNCATE TABLE auth_throttle, session, rent_reminders, users CASCADE");
  const person = (id: string, role: User["role"]) => ({ id, name: `Name ${id}`, email: `${id}@apply.invalid`, role, password: hash, kycStatus: "approved" as const });
  await db.insert(users).values([person("landlord", "landlord"), person("manager", "property_manager"), person("outsider", "property_manager"), person("sitting", "tenant")]);
  const property = (id: string, managerId: string | null) => ({ id, name: `House ${id}`, address: "1 Palm Road", region: "Lagos", ownerId: "landlord", managerId });
  await db.insert(properties).values([property("p", "manager"), property("own", null)]);
  const unit = (id: string, propertyId: string, over = {}) => ({ id, propertyId, unitNumber: id, type: "apartment" as const, rentAmount: "1200000", ...over });
  await db.insert(units).values([unit("u", "p"), unit("v", "p"), unit("short", "p", { rentalType: "shortlet" }), unit("taken", "p", { status: "occupied", currentTenantId: "sitting" }), unit("mine", "own")]);
  [manager, landlord, outsider] = await Promise.all(["manager", "landlord", "outsider"].map(signIn));
});
afterEach(() => { vi.restoreAllMocks(); for (const name of ["DIDIT_API_KEY", "DIDIT_WORKFLOW_ID", "DIDIT_WEBHOOK_SECRET"]) delete process.env[name]; });
afterAll(() => pool.end());

it("matches names in any order and says what is missing", () => {
  expect(sameName("Ada Ngozi Obi", "OBI ada")).toBe(true);
  expect(sameName("Adá Obi", "Ada Obi")).toBe(true);
  expect(sameName("Ada Obi", "Ada Eze")).toBe(false);
  expect(sameName("Ada", "Ada Obi")).toBe(false);
  expect(unfinished({}, [], "annual", false)).toEqual(["about", "work", "identity", "guarantor"]);
  expect(unfinished({ ...ANSWERS, guarantor: undefined } as any, [], "monthly", true)).toEqual([]);
  expect(unfinished({ ...ANSWERS, guarantor: undefined } as any, [], "quarterly", true)).toEqual(["guarantor"]);
  const business = { ...ANSWERS, work: { kind: "self_employed", business: "B", activity: "Tailoring", address: "Here" } } as any;
  expect(unfinished(business, [], "annual", true)).toEqual(["work"]);
  expect(unfinished(business, ["registration"], "annual", true)).toEqual([]);
  expect(unfinished(business, ["bank_statement"], "annual", true)).toEqual([]);
});

describe("inviting", () => {
  it("holds the unit and emails a private link, without an account, lease or rent", async () => {
    const { body } = await invite().expect(201);
    expect(body).toMatchObject({ emailed: true, name: "Ada Obi" });
    expect(body.link).toBeUndefined();
    expect(lastMail()).toMatchObject({ to: EMAIL });
    expect(lastMail().text).toContain("https://app.example/apply#token=");
    expect(await db.select().from(users).where(eq(users.email, EMAIL))).toEqual([]);
    expect(await db.select().from(leases)).toEqual([]);
    const held = (await manager.get("/api/properties/p/units").expect(200)).body.filter((unit: any) => unit.held).map((unit: any) => unit.id);
    expect(held).toEqual(["u"]);
    await manager.post("/api/leases").send({ propertyId: "p", unitId: "u", tenantId: "sitting", startDate: today, rentAmount: "1", status: "active" }).expect(409);
    await manager.patch("/api/units/u").send({ rentalType: "shortlet" }).expect(409);
    await invite({ email: "second@apply.invalid" }).expect(409);
    await invite({ email: "second@apply.invalid", unitId: "v" }).expect(201);
  });
  it("keeps a lease for someone else off a held unit", async () => {
    await db.update(users).set({ invitedBy: "manager" }).where(eq(users.id, "sitting"));
    await db.update(units).set({ status: "vacant", currentTenantId: null }).where(eq(units.id, "taken"));
    await invited();
    const lease = { propertyId: "p", unitId: "u", tenantId: "sitting", startDate: today, rentAmount: "1" };
    await manager.post("/api/leases").send({ ...lease, status: "active" }).expect(409);
    const { body: draft } = await manager.post("/api/leases").send({ ...lease, status: "draft" }).expect(201);
    await manager.patch(`/api/leases/${draft.id}`).send({ status: "active" }).expect(409);
  });
  it("lets only one of two invitations made at once have the unit", async () => {
    const answers = await Promise.all([invite(), invite({ email: "b@apply.invalid" }), invite({ email: "c@apply.invalid" })]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([201, 409, 409]);
  });
  it("refuses units that can't be let, people with accounts, and other companies", async () => {
    await invite({ unitId: "taken" }).expect(409);
    await invite({ unitId: "short" }).expect(409);
    await invite({ email: "SITTING@apply.invalid" }).expect(409);
    await invite({ leaseEnd: addDays(today, -1) }).expect(400);
    await invite({ rentAmount: "0" }).expect(400);
    await invite({}, outsider).expect(404);
    await invite({}, landlord).expect(404);
    await invite({ unitId: "mine" }, landlord).expect(201);
    await invite({ unitId: "mine" }, manager).expect(404);
    await request(app).post("/api/applications").send({}).expect(401);
  });
  it("gives the link to the manager only when the email didn't go, and can send it again", async () => {
    mail.mockRejectedValueOnce(new Error("down"));
    const { body } = await invite().expect(201);
    expect(body.emailed).toBe(false);
    await holder(tokenIn(body.link)).get().expect(200);
    await db.update(tenantApplications).set({ linkExpiresAt: new Date(Date.now() + 1000) });
    const again = await manager.post(`/api/applications/${body.id}/link`).expect(200);
    expect(again.body).toMatchObject({ emailed: true });
    expect(tokenIn(lastMail().text)).toBe(tokenIn(body.link));
    expect((await row(body.id)).linkExpiresAt.getTime()).toBeGreaterThan(Date.now() + 6 * 86_400_000);
    for (let i = 0; i < 4; i++) await manager.post(`/api/applications/${body.id}/link`).expect(200);
    await manager.post(`/api/applications/${body.id}/link`).expect(429);
  });
});

describe("the applicant's form", () => {
  it("opens only with the right link", async () => {
    const { id, ada } = await invited();
    expect((await ada.get().expect(200)).body).toMatchObject({ status: "invited", company: "Name manager", propertyName: "House p", unitNumber: "u", rentAmount: "1200000.00" });
    for (const token of ["", "x", id, `${id}.`, `${id}.wrong`, `${ada.token}x`, `other.${ada.token.split(".")[1]}`]) await holder(token).get().expect(404);
    await request(app).get(`/api/apply?token=${ada.token}`).expect(404);
    await db.update(tenantApplications).set({ linkVersion: 2 });
    await ada.get().expect(404);
  });
  it("asks for agreement first, then saves as they go", async () => {
    const { id, ada } = await invited();
    await ada.save(ANSWERS).expect(409);
    await ada.upload("id_front").expect(409);
    await ada.post("/consent", { agree: false }).expect(400);
    await ada.post("/consent", { agree: true }).expect(200);
    expect((await row(id))).toMatchObject({ consentVersion: "2027-01-01", consentAt: expect.any(Date) });
    await ada.save({ about: { fullName: "Ada" } }).expect(200);
    const { body } = await ada.save({ work: { kind: "employed", employer: "Acme", extra: "no" } }).expect(200);
    expect(body.answers).toEqual({ about: { fullName: "Ada", phone: "0803 000 0000" }, work: { kind: "employed", employer: "Acme" } });
    await ada.save({ about: { fullName: "x".repeat(1001) } }).expect(400);
  });
  it("takes photos and PDFs by what they really are", async () => {
    const { ada } = await filled();
    await ada.upload("id_front", Buffer.from("<html>not a photo at all</html>")).expect(400);
    await ada.upload("id_front", PDF, "id.pdf").expect(400);
    await ada.upload("anything").expect(400);
    await ada.upload("bank_statement", Buffer.concat([PDF, Buffer.alloc(4 * 1024 * 1024)]), "big.pdf").expect(400);
    await ada.upload("bank_statement", PDF, "s.pdf").expect(200);
    await ada.upload("id_front").expect(200);
    const { body } = await ada.upload("id_front").expect(200);
    expect(body.files.map((file: any) => file.kind).sort()).toEqual(["bank_statement", "id_front"]);
    for (let i = 0; i < 10; i++) await ada.upload("bank_statement", PDF, "s.pdf").expect(200);
    await ada.upload("bank_statement", PDF, "s.pdf").expect(409);
    await ada.remove(body.files[0].id).expect(200);
    expect(await db.select().from(applicationFiles)).toHaveLength(11);
  });
  it("can be sent only when complete, and not changed after that", async () => {
    const { id, ada } = await invited();
    await ada.post("/consent", { agree: true }).expect(200);
    expect((await ada.post("/submit").expect(400)).body.error).toMatch(/about you/);
    await ada.save({ ...ANSWERS, about: { ...ANSWERS.about, dateOfBirth: today } }).expect(200);
    expect((await ada.post("/submit").expect(400)).body.error).toMatch(/about you/);
    await ada.save({ ...ANSWERS, guarantor: {} }).expect(200);
    expect((await ada.post("/submit").expect(400)).body.error).toMatch(/ID check/);
    await ada.upload("id_front").expect(200); await ada.upload("selfie").expect(200);
    expect((await ada.post("/submit").expect(400)).body.error).toMatch(/guarantor/);
    await ada.save(ANSWERS).expect(200);
    const { body } = await ada.post("/submit").expect(200);
    // What they sent isn't shown again to anyone holding the link.
    expect(body).toMatchObject({ status: "submitted", answers: {}, files: [] });
    await ada.save(ANSWERS).expect(409);
    await ada.upload("selfie").expect(409);
    await ada.post("/submit").expect(409);
    expect(await told()).toEqual(["manager: An applicant is ready to check"]);
    expect((await manager.get(`/api/applications/${id}`)).body).toMatchObject({ status: "submitted", answers: ANSWERS, deletedOn: null });
  });
  it("deletes everything at once when they withdraw", async () => {
    const { ada } = await submitted();
    await ada.post("/withdraw").expect(200);
    expect(await db.select().from(tenantApplications)).toEqual([]);
    expect(await db.select().from(applicationFiles)).toEqual([]);
    expect(await told()).toEqual(["manager: An applicant withdrew"]);
    expect((await db.select().from(notifications))[0].message).not.toContain("Ada");
    await ada.get().expect(404);
    await invite().expect(201);
  });
});

describe("checking and deciding", () => {
  it("records who checked what, and never on the applicant's word alone", async () => {
    const { id } = await submitted();
    await check(id, "work", { contact: undefined }).expect(400);
    await check(id, "work", { contact: { ...contact, source: "applicant" } }).expect(400);
    await check(id, "work", { contact: { ...contact, date: addDays(today, 1) } }).expect(400);
    await check(id, "work", { passed: false }).expect(400);
    await check(id, "work", { passed: false, note: "They don't know this person" }).expect(200);
    await check(id, "work").expect(200);
    const { body } = await manager.get(`/api/applications/${id}`).expect(200);
    expect(body.found).toEqual([expect.objectContaining({ kind: "work", result: "passed", by: "Name manager", details: contact })]);
    expect(await db.select().from(applicationChecks)).toHaveLength(2);
    const early = await invited({ unitId: "v", email: "early@apply.invalid" });
    await check(early.id, "work").expect(409);
  });
  it("needs every check, or a written reason, before approving", async () => {
    const { id } = await submitted();
    expect((await manager.post(`/api/applications/${id}/approve`).expect(409)).body.error).toMatch(/identity, work or income, guarantor/);
    await manager.post(`/api/applications/${id}/approve`).send({ overrideReason: "short" }).expect(409);
    const { body } = await manager.post(`/api/applications/${id}/approve`).send({ overrideReason: "Known to us for ten years" }).expect(200);
    expect(body.status).toBe("approved");
    expect(await row(id)).toMatchObject({ overrideReason: "Known to us for ten years", decidedBy: "manager" });
  });
  it("starts the account, lease and rent together on approval", async () => {
    const { id, ada } = await checked();
    mail.mockClear();
    const { body } = await manager.post(`/api/applications/${id}/approve`).expect(200);
    expect(body).toMatchObject({ emailed: true, name: "Ada Ngozi Obi" });
    expect(body.temporaryPassword).toBeUndefined();
    const password = mail.mock.calls.map(([message]) => message).find((message) => message.to === EMAIL).text.match(/Temporary password: (\S+)/)![1];
    const tenant = await signInWith(EMAIL, password);
    expect((await tenant.get("/api/user")).body).toMatchObject({ role: "tenant", kycStatus: "approved", name: "Ada Ngozi Obi" });
    expect((await tenant.get("/api/leases").expect(200)).body).toEqual([expect.objectContaining({ unitId: "u", status: "active", rentAmount: "1200000.00", depositAmount: "100000.00" })]);
    expect(await db.select().from(rentInstalments)).toEqual([expect.objectContaining({ amount: "1200000.00", dueDate: today })]);
    expect((await db.select().from(units).where(eq(units.id, "u")))[0]).toMatchObject({ status: "occupied", currentTenantId: body.tenantId });
    // The landlord hears the outcome and nothing else.
    const landlords = (await db.select().from(notifications).where(eq(notifications.userId, "landlord")));
    expect(landlords.map((item) => item.title)).toEqual(["New tenant approved"]);
    await landlord.get(`/api/applications/${id}`).expect(404);
    await manager.post(`/api/applications/${id}/approve`).expect(409);
    expect((await ada.get().expect(200)).body).toMatchObject({ status: "approved", answers: {} });
    const [log] = await db.select().from(activityLog).where(eq(activityLog.action, "Approved an applicant"));
    expect(log.detail).toBeNull();
  });
  it("approves once when two people press at the same time, and not at all if the unit has gone", async () => {
    const { id } = await checked();
    const answers = await Promise.all([1, 2].map(() => manager.post(`/api/applications/${id}/approve`)));
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
    expect(await db.select().from(leases)).toHaveLength(1);
    const second = await submitted({ unitId: "v", email: "b@apply.invalid" });
    await db.update(units).set({ status: "occupied" }).where(eq(units.id, "v"));
    await manager.post(`/api/applications/${second.id}/approve`).send({ overrideReason: "Known to us for years" }).expect(409);
    expect((await row(second.id)).status).toBe("submitted");
    expect(await db.select().from(users).where(eq(users.email, "b@apply.invalid"))).toEqual([]);
  });
  it("shows the password only if the approval email didn't go", async () => {
    const { id } = await checked();
    mail.mockRejectedValueOnce(new Error("down"));
    const { body } = await manager.post(`/api/applications/${id}/approve`).expect(200);
    expect(body.emailed).toBe(false);
    await signInWith(EMAIL, body.temporaryPassword);
  });
  it("asks for more at most twice, and has those parts checked again", async () => {
    const { id, ada } = await checked();
    await manager.post(`/api/applications/${id}/more`).send({ parts: ["identity"], note: "" }).expect(400);
    await manager.post(`/api/applications/${id}/more`).send({ parts: ["identity"], note: "The photo is blurred" }).expect(200);
    expect(lastMail().text).toContain("The photo is blurred");
    const { body } = await ada.get().expect(200);
    expect(body).toMatchObject({ status: "changes", requestNote: "The photo is blurred", files: [] });
    expect(body.answers.work.employer).toBe("Acme");
    expect((await ada.post("/submit").expect(400)).body.error).toMatch(/ID check/);
    await ada.upload("id_front").expect(200); await ada.upload("selfie").expect(200);
    // Changing an answer that was already checked means checking it again.
    await ada.save({ ...ANSWERS, work: { ...ANSWERS.work, employer: "Other Ltd" } }).expect(200);
    await ada.post("/submit").expect(200);
    expect((await manager.get(`/api/applications/${id}`)).body.checks).toEqual([{ kind: "identity", result: null }, { kind: "work", result: null }, { kind: "guarantor", result: "passed" }]);
    await manager.post(`/api/applications/${id}/more`).send({ parts: [], note: "Once more please" }).expect(200);
    await ada.post("/submit").expect(200);
    await manager.post(`/api/applications/${id}/more`).send({ parts: [], note: "And again please" }).expect(409);
  });
  it("turns someone down politely, keeps the reason private, and lets them ask once", async () => {
    const { id, ada } = await submitted();
    await manager.post(`/api/applications/${id}/reject`).send({}).expect(400);
    await manager.post(`/api/applications/${id}/reject`).send({ reason: "Employer denied it" }).expect(200);
    expect(lastMail().text).not.toContain("Employer denied it");
    const mine = (await ada.get().expect(200)).body;
    expect(JSON.stringify(mine)).not.toContain("Employer denied it");
    expect(mine).toMatchObject({ status: "rejected", canAskAgain: true });
    await ada.post("/review", { message: "My employer moved office" }).expect(200);
    await ada.post("/review", { message: "My employer moved office" }).expect(409);
    await manager.post(`/api/applications/${id}/reopen`).expect(200);
    expect((await manager.get(`/api/applications/${id}`)).body).toMatchObject({ status: "submitted", reviewMessage: "My employer moved office" });
    await manager.post(`/api/applications/${id}/reject`).send({ reason: "Still not right" }).expect(200);
    await invite({ email: "next@apply.invalid" }).expect(201);
    await manager.post(`/api/applications/${id}/reopen`).expect(409);
  });
  it("frees the unit when cancelled", async () => {
    const { id, ada } = await submitted();
    await manager.post(`/api/applications/${id}/cancel`).expect(200);
    await ada.post("/submit").expect(409);
    await manager.post(`/api/applications/${id}/approve`).send({ overrideReason: "Known to us for years" }).expect(409);
    await invite({ email: "next@apply.invalid" }).expect(201);
  });
  it("shows documents only to the company, and never lets them run or be kept", async () => {
    const { id } = await submitted();
    const [file] = (await manager.get(`/api/applications/${id}`)).body.files, url = `/api/applications/${id}/files/${file.id}`;
    const { headers } = await manager.get(url).expect(200);
    expect(headers).toMatchObject({ "cache-control": "private, no-store", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox" });
    for (const client of [landlord, outsider]) {
      await client.get(url).expect(404);
      await client.get(`/api/applications/${id}`).expect(404);
      await client.post(`/api/applications/${id}/approve`).send({ overrideReason: "Known to us for years" }).expect(404);
      expect((await client.get("/api/applications").expect(200)).body).toEqual([]);
    }
  });
  it("keeps a managed tenant's own ID from the landlord too", async () => {
    await db.update(users).set({ kycStatus: "pending" }).where(eq(users.id, "sitting"));
    expect((await landlord.get("/api/kyc/pending").expect(200)).body.tenants).toEqual([]);
    await landlord.post("/api/kyc/sitting/review").send({ approve: true }).expect(403);
    await landlord.get("/api/kyc/sitting/document").expect(404);
    expect((await manager.get("/api/kyc/pending").expect(200)).body.tenants).toHaveLength(1);
  });
});

describe("identity checks by Didit", () => {
  let status = "Not Started", made = 0, broken = false, name = "ADA NGOZI OBI";
  const calls: string[] = [], sent: any[] = [];
  const owners = new Map<string, string>();
  beforeEach(() => {
    Object.assign(process.env, { DIDIT_API_KEY: "test-key", DIDIT_WORKFLOW_ID: "flow", DIDIT_WEBHOOK_SECRET: "hook-secret" });
    status = "Not Started"; made = 0; broken = false; name = "ADA NGOZI OBI"; calls.length = sent.length = 0; owners.clear();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input), method = init?.method ?? "GET";
      expect(url.startsWith("https://verification.didit.me/v3/session/")).toBe(true);
      calls.push(`${method} ${url.slice("https://verification.didit.me/v3/session/".length)}`);
      if (broken) return new Response("down", { status: 503 });
      if (method === "POST") {
        const body = JSON.parse(String(init!.body)); sent.push(body);
        const unfinishedOne = made > 0 && ["Not Started", "In Progress"].includes(status);
        if (!unfinishedOne) { made++; status = "Not Started"; }
        owners.set(`s${made}`, body.vendor_data);
        return Response.json({ session_id: `s${made}`, url: `https://verify.didit.me/s${made}`, status }, { status: 201 });
      }
      const id = url.split("/").at(-3)!;
      if (method === "DELETE") return new Response(null, { status: 200 });
      return Response.json({ session_id: id, status, vendor_data: owners.get(id), id_verifications: [{ full_name: name, date_of_birth: "1990-05-01", document_type: "Passport", document_number: "A1234567", issuing_state: "NGA", warnings: [] }], face_matches: [{ score: 97.4 }], liveness_checks: [{ status: "Approved" }] });
    });
  });
  const hook = (session: string, over: { secret?: string; at?: number } = {}) => {
    const raw = JSON.stringify({ webhook_type: "status.updated", session_id: session, status }), at = over.at ?? Math.floor(Date.now() / 1000);
    return request(app).post("/api/didit/webhook").set("Content-Type", "application/json").set("X-Timestamp", String(at)).set("X-Signature", createHmac("sha256", over.secret ?? "hook-secret").update(raw).digest("hex")).send(raw);
  };

  it("sends Didit only our reference, and keeps no document number", async () => {
    const { id, ada } = await filled();
    await ada.upload("id_front").expect(409);
    expect((await ada.post("/identity").expect(200)).body).toEqual({ url: "https://verify.didit.me/s1" });
    expect(sent).toEqual([{ workflow_id: "flow", vendor_data: id, callback: "https://app.example/apply" }]);
    expect((await ada.post("/submit").expect(400)).body.error).toMatch(/isn't finished/);
    status = "Approved";
    expect((await ada.get().expect(200)).body.identity).toEqual({ service: true, state: "done" });
    await ada.post("/submit").expect(200);
    const { body } = await manager.get(`/api/applications/${id}`).expect(200);
    expect(body.found[0]).toMatchObject({ kind: "identity", result: "passed", by: null, details: { name: "ADA NGOZI OBI", faceMatch: 97 } });
    expect(JSON.stringify(await db.select().from(applicationChecks))).not.toContain("A1234567");
    // A pass is not a decision.
    expect(body.status).toBe("submitted");
    await manager.post(`/api/applications/${id}/approve`).expect(409);
  });
  it("waits when Didit is down, and doesn't lose anything", async () => {
    const { ada } = await filled();
    broken = true;
    await ada.post("/identity").expect(503);
    expect((await ada.get().expect(200)).body).toMatchObject({ status: "invited", answers: { work: { employer: "Acme" } } });
    broken = false;
    await ada.post("/identity").expect(200);
    broken = true;
    await ada.get().expect(200);
    await ada.post("/submit").expect(400);
  });
  it("believes only signed, recent messages, and then asks Didit itself", async () => {
    const { id, ada } = await filled();
    await ada.post("/identity").expect(200);
    status = "Declined"; calls.length = 0;
    await hook("s1", { secret: "wrong" }).expect(401);
    await hook("s1", { at: Math.floor(Date.now() / 1000) - 600 }).expect(401);
    await request(app).post("/api/didit/webhook").send({ session_id: "s1" }).expect(401);
    expect(calls).toEqual([]);
    await hook("s1").expect(200);
    await hook("s1").expect(200);
    expect(await db.select().from(applicationChecks)).toEqual([expect.objectContaining({ applicationId: id, result: "failed", checkedBy: null })]);
    await hook("unknown").expect(200);
    broken = true;
    await hook("s1").expect(500);
  });
  it("ignores a result for someone else, or for a check that has been replaced", async () => {
    const { id, ada } = await filled();
    await ada.post("/identity").expect(200);
    status = "Approved"; owners.set("s1", "someone-else");
    await hook("s1").expect(200);
    expect(await db.select().from(applicationChecks)).toEqual([]);
    owners.set("s1", id);
    await hook("s1").expect(200);
    await ada.post("/submit").expect(200);
    await manager.post(`/api/applications/${id}/more`).send({ parts: ["identity"], note: "Use your passport" }).expect(200);
    await hook("s1").expect(200);
    expect((await ada.get()).body.identity.state).toBe("none");
    await ada.post("/identity").expect(200);
    expect((await row(id)).identitySessions).toEqual(["s1", "s2"]);
    await hook("s1").expect(200);
    expect((await row(id)).identityStatus).toBe("Not Started");
  });
  it("lets them start again a limited number of times, since each check costs money", async () => {
    const { id, ada } = await filled();
    for (let i = 1; i <= 3; i++) { await ada.post("/identity").expect(200); await ada.post("/identity").expect(200); status = "Abandoned"; }
    expect((await row(id)).identitySessions).toEqual(["s1", "s2", "s3"]);
    expect((await ada.post("/identity").expect(409)).body.error).toMatch(/all your tries/);
  });
  it("deletes what Didit holds too, and tries again the next day if it can't", async () => {
    const { ada } = await filled();
    await ada.post("/identity").expect(200);
    broken = true;
    await ada.post("/withdraw").expect(200);
    const [left] = await db.select().from(tenantApplications);
    expect(left).toMatchObject({ name: "Deleted", email: "", phone: null, details: {}, identitySessions: ["s1"] });
    expect((await manager.get("/api/applications")).body).toEqual([]);
    await manager.get(`/api/applications/${left.id}`).expect(404);
    await invite().expect(201);
    broken = false; calls.length = 0;
    await cron();
    expect(calls).toEqual(["DELETE s1/delete/"]);
    expect(await db.select().from(tenantApplications)).toHaveLength(1);
  });
});

describe("the daily round", () => {
  const ends = (id: string, days: number) => db.update(tenantApplications).set({ linkExpiresAt: new Date(Date.now() + days * 86_400_000) }).where(eq(tenantApplications.id, id));
  it("reminds once, then expires and frees the unit, and can be opened again", async () => {
    const { id, ada } = await filled();
    await cron();
    mail.mockClear();
    await ends(id, 1.5);
    await cron(); await cron();
    expect(mail.mock.calls.filter(([message]) => message.to === EMAIL).map(([message]) => message.subject)).toEqual(["Finish your application"]);
    await ends(id, -0.1);
    await ada.save(ANSWERS).expect(409);
    expect((await ada.get().expect(200)).body.status).toBe("expired");
    await cron();
    expect((await row(id)).status).toBe("expired");
    expect(await told()).toEqual(["manager: An application ran out of time"]);
    await manager.post(`/api/applications/${id}/link`).expect(200);
    expect((await ada.get().expect(200)).body).toMatchObject({ status: "invited", answers: { work: { employer: "Acme" } } });
  });
  it("lets someone else in as soon as a link has run out, without waiting for the round", async () => {
    const { id } = await invited();
    await ends(id, -0.1);
    await invite({ email: "next@apply.invalid" }).expect(201);
    expect((await row(id)).status).toBe("expired");
    await manager.post(`/api/applications/${id}/link`).expect(409);
  });
  it("never expires an application that is waiting for the company", async () => {
    const { id } = await submitted();
    await ends(id, -30);
    await cron();
    expect((await row(id)).status).toBe("submitted");
    await invite({ email: "next@apply.invalid" }).expect(409);
  });
  it("deletes unsuccessful applications after 90 days and keeps approved ones", async () => {
    const approved = await checked();
    await manager.post(`/api/applications/${approved.id}/approve`).expect(200);
    const turned = await submitted({ unitId: "v", email: "b@apply.invalid" });
    await manager.post(`/api/applications/${turned.id}/reject`).send({ reason: "Not suitable" }).expect(200);
    const closed = (days: number) => db.update(tenantApplications).set({ closedAt: sql`NOW() - make_interval(days => ${days})` as any });
    await closed(89); await cron();
    expect(await db.select().from(tenantApplications)).toHaveLength(2);
    await closed(91); await cron();
    expect((await db.select().from(tenantApplications)).map((item) => item.id)).toEqual([approved.id]);
    expect((await db.select().from(applicationFiles)).every((file) => file.applicationId === approved.id)).toBe(true);
    expect(await db.select().from(notifications).where(eq(notifications.relatedId, turned.id))).toEqual([]);
  });
  it("makes the same link for the same application, and a new one when its version changes", () => {
    const a = tokenFor({ id: "x", linkVersion: 1 });
    expect(tokenFor({ id: "x", linkVersion: 1 })).toBe(a);
    expect(tokenFor({ id: "x", linkVersion: 2 })).not.toBe(a);
  });
});
