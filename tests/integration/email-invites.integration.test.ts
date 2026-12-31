import { beforeAll, beforeEach, afterAll, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { db, pool } from "../../server/db";
import { hashPassword } from "../../server/auth";
import { createApp } from "../../server/index";
import { properties, users } from "../../shared/schema";

// Hoisted with vi.mock, which runs before the rest of this file.
const sendMock = vi.hoisted(() => vi.fn());
vi.mock("../../server/mailer", () => ({ isEmailConfigured: () => true, deliverEmail: sendMock }));

const ids = {
  managerA: "email-manager-a",
  ownerA: "email-owner-a",
  propertyA: "email-property-a",
};
let app: Awaited<ReturnType<typeof createApp>>["app"];
const plainPassword = "integration-password";
let passwordHash = "";
type SuperAgentTest = request.SuperAgentTest;

async function agent(email: string): Promise<SuperAgentTest> {
  const client = request.agent(app);
  await client.post("/api/login").send({ email, password: plainPassword }).expect(200);
  return client;
}

async function seed() {
  await pool.query("TRUNCATE TABLE notifications, messages, property_staff_assignments, expenses, maintenance_requests, payments, leases, tenancy, units, properties, users CASCADE");
  await db.insert(users).values([
    { id: ids.managerA, name: "Manager A", email: `${ids.managerA}@integration.invalid`, role: "property_manager", password: passwordHash, phone: null, profilePhotoUrl: null },
    { id: ids.ownerA, name: "Owner A", email: `${ids.ownerA}@integration.invalid`, role: "landlord", password: passwordHash, phone: null, profilePhotoUrl: null },
  ]);
  await db.insert(properties).values([
    { id: ids.propertyA, name: "Alpha", address: "A", region: "Lagos", ownerId: ids.ownerA, managerId: ids.managerA },
  ]);
}

beforeAll(async () => {
  passwordHash = await hashPassword(plainPassword);
  ({ app } = await createApp());
});
beforeEach(async () => {
  sendMock.mockClear();
  sendMock.mockResolvedValue(undefined);
  await seed();
});
afterAll(async () => { await pool.end(); });

describe("invite emails", () => {
  it("emails a newly invited landlord when a property manager creates a property", async () => {
    const manager = await agent(`${ids.managerA}@integration.invalid`);
    const res = await manager.post("/api/properties").send({
      name: "New Build",
      address: "123 Street",
      region: "Lagos",
      ownerEmail: "new-owner@integration.invalid",
      ownerName: "New Owner",
    }).expect(201);

    expect(res.body.ownerTemporaryPassword).toBeTruthy();
    expect(res.body.ownerInviteEmailSent).toBe(true);
    expect(sendMock).toHaveBeenCalledTimes(1);
    const call = sendMock.mock.calls[0][0];
    expect(call.to).toBe("new-owner@integration.invalid");
    expect(call.subject).toMatch(/property owner/i);
  });

  it("emails a newly invited maintenance-staff member added to a property roster", async () => {
    const manager = await agent(`${ids.managerA}@integration.invalid`);
    const res = await manager.post(`/api/properties/${ids.propertyA}/maintenance-staff`).send({
      email: "new-staff@integration.invalid",
      name: "New Staff",
    }).expect(201);

    expect(res.body.temporaryPassword).toBeTruthy();
    expect(res.body.inviteEmailSent).toBe(true);
    expect(sendMock).toHaveBeenCalledTimes(1);
    const call = sendMock.mock.calls[0][0];
    expect(call.to).toBe("new-staff@integration.invalid");
    expect(call.subject).toMatch(/maintenance staff/i);
  });

  it("emails a newly created tenant", async () => {
    const manager = await agent(`${ids.managerA}@integration.invalid`);
    const res = await manager.post("/api/tenants").send({
      name: "New Tenant",
      email: "new-tenant@integration.invalid",
    }).expect(201);

    expect(res.body.temporaryPassword).toBeTruthy();
    expect(res.body.inviteEmailSent).toBe(true);
    expect(sendMock).toHaveBeenCalledTimes(1);
    const call = sendMock.mock.calls[0][0];
    expect(call.to).toBe("new-tenant@integration.invalid");
    expect(call.subject).toMatch(/tenant/i);
  });

  it("still returns the temporary password when the email fails to send", async () => {
    sendMock.mockRejectedValueOnce(new Error("Email service unavailable"));
    const manager = await agent(`${ids.managerA}@integration.invalid`);
    const res = await manager.post("/api/tenants").send({
      name: "Fallback Tenant",
      email: "fallback-tenant@integration.invalid",
    }).expect(201);

    expect(res.body.inviteEmailSent).toBe(false);
    expect(res.body.temporaryPassword).toBeTruthy();
  });
});
