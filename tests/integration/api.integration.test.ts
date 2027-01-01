import { beforeAll, beforeEach, afterAll, describe, expect, it } from "vitest";
import request from "supertest";
import { db, pool } from "../../server/db";
import { hashPassword } from "../../server/auth";
import { createApp } from "../../server/index";
import {
  expenses, leases, maintenanceRequests, payments, properties, units, users,
} from "../../shared/schema";

const ids = {
  ownerA: "owner-a", ownerB: "owner-b", managerA: "manager-a", managerB: "manager-b",
  tenantA: "tenant-a", tenantB: "tenant-b", staffA: "staff-a", staffB: "staff-b",
  propertyA: "property-a", propertyB: "property-b", unitA: "unit-a", unitB: "unit-b",
  leaseA: "lease-a", leaseB: "lease-b",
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
  const person = (id: string, role: "landlord" | "property_manager" | "tenant" | "maintenance_staff") => ({
    id, name: id, email: `${id}@integration.invalid`, role, password: passwordHash, phone: null, profilePhotoUrl: null,
    kycStatus: "approved" as const,
  });
  await db.insert(users).values([
    person(ids.ownerA, "landlord"), person(ids.ownerB, "landlord"),
    person(ids.managerA, "property_manager"), person(ids.managerB, "property_manager"),
    person(ids.tenantA, "tenant"), person(ids.tenantB, "tenant"),
    person(ids.staffA, "maintenance_staff"), person(ids.staffB, "maintenance_staff"),
  ]);
  await db.insert(properties).values([
    { id: ids.propertyA, name: "Alpha", address: "A", region: "Lagos", ownerId: ids.ownerA, managerId: ids.managerA },
    { id: ids.propertyB, name: "Beta", address: "B", region: "Lagos", ownerId: ids.ownerB, managerId: ids.managerB },
  ]);
  await db.insert(units).values([
    { id: ids.unitA, propertyId: ids.propertyA, unitNumber: "A1", type: "apartment", status: "occupied", currentTenantId: ids.tenantA, rentAmount: "2800" },
    { id: ids.unitB, propertyId: ids.propertyB, unitNumber: "B1", type: "apartment", status: "occupied", currentTenantId: ids.tenantB, rentAmount: "1000" },
  ]);
  await db.insert(leases).values([
    { id: ids.leaseA, propertyId: ids.propertyA, unitId: ids.unitA, tenantId: ids.tenantA, startDate: new Date("2025-02-15T00:00:00+01:00"), rentAmount: "2800", status: "active", createdBy: ids.managerA },
    { id: ids.leaseB, propertyId: ids.propertyB, unitId: ids.unitB, tenantId: ids.tenantB, startDate: new Date("2025-01-01T00:00:00+01:00"), rentAmount: "1000", status: "active", createdBy: ids.managerB },
  ]);
}

beforeAll(async () => {
  passwordHash = await hashPassword(plainPassword);
  ({ app } = await createApp());
});
beforeEach(seed);
afterAll(async () => { await pool.end(); });

describe("portfolio and role isolation", () => {
  it("scopes manager/owner portfolios and tenant/staff empty responses", async () => {
    const manager = await agent(`${ids.managerA}@integration.invalid`);
    const owner = await agent(`${ids.ownerA}@integration.invalid`);
    const tenant = await agent(`${ids.tenantA}@integration.invalid`);
    const staff = await agent(`${ids.staffA}@integration.invalid`);
    expect((await manager.get("/api/properties").expect(200)).body.map((p: any) => p.id)).toEqual([ids.propertyA]);
    expect((await owner.get("/api/properties").expect(200)).body.map((p: any) => p.id)).toEqual([ids.propertyA]);
    await manager.get(`/api/properties/${ids.propertyB}`).expect(403);
    await tenant.get(`/api/properties/${ids.propertyB}`).expect(403);
    expect((await staff.get("/api/maintenance").expect(200)).body).toEqual([]);
    await staff.get("/api/payments").expect(403);
    await tenant.get("/api/expenses").expect(403);
    await request(app).get("/api/properties").expect(401);
  });

  it("rejects cross-portfolio payment, lease, and maintenance mutations without changing them", async () => {
    await db.insert(payments).values({
      id: "payment-b", tenantId: ids.tenantB, unitId: ids.unitB, leaseId: ids.leaseB,
      amount: "1000", paymentMethod: "cash", period: "2025-02", status: "pending",
    });
    await db.insert(maintenanceRequests).values({
      id: "work-b", propertyId: ids.propertyB, unitId: ids.unitB, requestedBy: ids.tenantB,
      title: "Lock", description: "broken", category: "repair",
    });
    const manager = await agent(`${ids.managerA}@integration.invalid`);
    await manager.patch(`/api/payments/payment-b`).send({ status: "failed" }).expect(403);
    await manager.patch(`/api/leases/${ids.leaseB}`).send({ status: "terminated" }).expect(403);
    await manager.patch("/api/maintenance/work-b").send({ priority: "high" }).expect(403);
    expect((await db.select().from(payments)).find((p) => p.id === "payment-b")?.status).toBe("pending");
    expect((await db.select().from(leases)).find((lease) => lease.id === ids.leaseB)?.status).toBe("active");
    expect((await db.select().from(maintenanceRequests)).find((work) => work.id === "work-b")?.priority).toBe("medium");
  });
});

describe("payments and financial rules", () => {
  const payment = (period = "2025-02") => ({
    unitId: ids.unitA, leaseId: ids.leaseA, amount: "2800", paymentMethod: "bank_transfer", period,
  });
  it("requires canonical periods, prevents duplicate races, and permits failed retries", async () => {
    const tenant = await agent(`${ids.tenantA}@integration.invalid`);
    await tenant.post("/api/payments").send(payment("February 2025")).expect(400);
    const results = await Promise.all([
      tenant.post("/api/payments").send(payment()).then(r => r.status),
      tenant.post("/api/payments").send(payment()).then(r => r.status),
    ]);
    expect(results.sort()).toEqual([201, 409]);
    const manager = await agent(`${ids.managerA}@integration.invalid`);
    const first = (await manager.post("/api/payments").send({ ...payment("2025-03"), tenantId: ids.tenantA, status: "failed" }).expect(201)).body;
    await manager.patch(`/api/payments/${first.id}`).send({ status: "completed" }).expect(409);
    await manager.post("/api/payments").send({ ...payment("2025-03"), tenantId: ids.tenantA, status: "completed" }).expect(201);
  });

  it("only allows pending payment verification once and excludes demo data", async () => {
    const tenant = await agent(`${ids.tenantA}@integration.invalid`);
    const created = (await tenant.post("/api/payments").send(payment()).expect(201)).body;
    const manager = await agent(`${ids.managerA}@integration.invalid`);
    const completed = await manager.patch(`/api/payments/${created.id}`).send({ status: "completed" }).expect(200);
    expect(completed.body.verifiedBy).toBe(ids.managerA);
    await manager.patch(`/api/payments/${created.id}`).send({ status: "failed" }).expect(409);
    expect((await db.select().from(payments)).find((payment) => payment.id === created.id)?.status).toBe("completed");
    await db.insert(expenses).values({ propertyId: ids.propertyA, category: "operating", description: "demo-only", amount: "999", expenseDate: new Date("2025-02-18T10:00:00+01:00"), isDemo: true, createdBy: ids.managerA });
    const summary = await manager.get("/api/financial-summary?period=2025-02").expect(200);
    expect(summary.body.totals.collectedRent).toBe(2800);
    expect(summary.body.totals.operatingExpenses).toBe(0);
    expect(summary.body.totals.expectedRent).toBeCloseTo(1400, 5);
  });

  it("does not double-count linked maintenance costs", async () => {
    await db.insert(maintenanceRequests).values({ id: "work-a", propertyId: ids.propertyA, unitId: ids.unitA, requestedBy: ids.tenantA, assignedTo: ids.staffA, title: "Leak", description: "Leak", category: "plumbing", status: "completed", actualCost: "300", completedAt: new Date("2025-02-20T10:00:00+01:00") });
    await db.insert(expenses).values({ propertyId: ids.propertyA, unitId: ids.unitA, category: "maintenance", description: "invoice", amount: "250", expenseDate: new Date("2025-02-21T10:00:00+01:00"), maintenanceRequestId: "work-a", status: "approved", isDemo: false, createdBy: ids.managerA });
    const manager = await agent(`${ids.managerA}@integration.invalid`);
    expect((await manager.get("/api/financial-summary?period=2025-02").expect(200)).body.totals.maintenanceCosts).toBe(250);
  });
});

describe("lease and maintenance workflow", () => {
  it("changes occupancy only through lease transitions", async () => {
    const manager = await agent(`${ids.managerA}@integration.invalid`);
    await manager.patch(`/api/units/${ids.unitA}`).send({ status: "vacant", currentTenantId: null }).expect(400);
    await manager.patch(`/api/units/${ids.unitA}`).send({ unitNumber: "renamed", leaseEnd: null }).expect(400);
    expect((await db.select().from(units)).find(u => u.id === ids.unitA)?.status).toBe("occupied");
    await manager.patch(`/api/leases/${ids.leaseA}`).send({ status: "terminated", terminationReason: "move" }).expect(200);
    expect((await db.select().from(units)).find(u => u.id === ids.unitA)?.status).toBe("vacant");
  });

  it("activates leases atomically and rolls back a failed activation without a draft orphan", async () => {
    await db.insert(units).values([
      { id: "unit-vacant", propertyId: ids.propertyA, unitNumber: "A2", type: "apartment", status: "vacant", rentAmount: "1500" },
      { id: "unit-reserved", propertyId: ids.propertyA, unitNumber: "A3", type: "apartment", status: "reserved", rentAmount: "1500" },
    ]);
    const manager = await agent(`${ids.managerA}@integration.invalid`);
    const payload = (unitId: string) => ({
      propertyId: ids.propertyA, unitId, tenantId: ids.tenantA, startDate: "2025-03-01T00:00:00+01:00",
      rentAmount: "1500", status: "active",
    });
    const activated = await manager.post("/api/leases").send(payload("unit-vacant")).expect(201);
    expect(activated.body.status).toBe("active");
    expect((await db.select().from(units)).find((unit) => unit.id === "unit-vacant")?.currentTenantId).toBe(ids.tenantA);
    await manager.post("/api/leases").send(payload("unit-reserved")).expect(409);
    expect((await db.select().from(leases)).filter((lease) => lease.unitId === "unit-reserved")).toHaveLength(0);
  });

  it("allows only one of two concurrent active lease assignments for a vacant unit", async () => {
    await db.insert(units).values({
      id: "unit-race",
      propertyId: ids.propertyA,
      unitNumber: "A4",
      type: "apartment",
      status: "vacant",
      rentAmount: "1500",
    });
    await db.insert(users).values({ id: "tenant-new", name: "New", email: "new@integration.invalid", role: "tenant", password: passwordHash, invitedBy: ids.managerA });
    const [managerOne, managerTwo] = await Promise.all([
      agent(`${ids.managerA}@integration.invalid`),
      agent(`${ids.managerA}@integration.invalid`),
    ]);
    const payload = (tenantId: string) => ({
      propertyId: ids.propertyA,
      unitId: "unit-race",
      tenantId,
      startDate: "2025-03-01T00:00:00+01:00",
      rentAmount: "1500",
      status: "active",
    });

    const responses = await Promise.all([
      managerOne.post("/api/leases").send(payload(ids.tenantA)),
      managerTwo.post("/api/leases").send(payload("tenant-new")),
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    const winningResponse = responses.find((response) => response.status === 201);
    expect(winningResponse?.body.status).toBe("active");

    const unitLeases = (await db.select().from(leases)).filter((lease) => lease.unitId === "unit-race");
    expect(unitLeases).toHaveLength(1);
    expect(unitLeases[0].status).toBe("active");
    expect(unitLeases[0].id).toBe(winningResponse?.body.id);

    const assignedUnit = (await db.select().from(units)).find((unit) => unit.id === "unit-race");
    expect(assignedUnit?.status).toBe("occupied");
    expect(assignedUnit?.currentTenantId).toBe(unitLeases[0].tenantId);
    expect(assignedUnit?.currentTenantId).toBe(winningResponse?.body.tenantId);
  });

  it("links staff per property, notifies tenant workflow, and enforces lifecycle notes", async () => {
    const manager = await agent(`${ids.managerA}@integration.invalid`);
    const tenant = await agent(`${ids.tenantA}@integration.invalid`);
    await manager.post(`/api/properties/${ids.propertyA}/maintenance-staff`).send({ email: `${ids.staffA}@integration.invalid` }).expect(201);
    const work = (await tenant.post("/api/maintenance").send({ propertyId: ids.propertyA, unitId: ids.unitA, title: "Tap", description: "broken", category: "plumbing", priority: "high" }).expect(201)).body;
    expect((await manager.get("/api/notifications").expect(200)).body.some((n: any) => n.relatedId === work.id)).toBe(true);
    // A valid staff account is insufficient: it must be linked to this property.
    await manager.patch(`/api/maintenance/${work.id}`).send({ assignedTo: ids.staffB }).expect(400);
    await manager.post(`/api/properties/${ids.propertyA}/maintenance-staff`).send({ email: `${ids.staffB}@integration.invalid` }).expect(201);
    await manager.patch(`/api/maintenance/${work.id}`).send({ assignedTo: ids.staffB }).expect(200);
    const staff = await agent(`${ids.staffB}@integration.invalid`);
    await staff.patch(`/api/maintenance/${work.id}`).send({ status: "in_progress" }).expect(200);
    await staff.patch(`/api/maintenance/${work.id}`).send({ status: "completed" }).expect(400);
    await staff.patch(`/api/maintenance/${work.id}`).send({ status: "completed", completionNotes: "Replaced washer", actualCost: "20" }).expect(200);
    expect((await tenant.get("/api/notifications").expect(200)).body.some((n: any) => n.relatedId === work.id)).toBe(true);
    await manager.patch(`/api/maintenance/${work.id}`).send({ status: "closed" }).expect(200);
    await manager.patch(`/api/maintenance/${work.id}`).send({ assignedTo: ids.staffA }).expect(409);
  });
});

describe("migrated integration schema", () => {
  it("contains the migration-added columns, indexes, and lifecycle constraint in the isolated schema", async () => {
    const columns = await pool.query<{ table_name: string; column_name: string }>(
      `SELECT table_name, column_name
         FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND (table_name, column_name) IN (
            ('leases', 'notice_given_at'), ('leases', 'termination_reason'),
            ('expenses', 'maintenance_request_id'), ('payments', 'lease_id'),
            ('payments', 'verified_by'), ('properties', 'updated_at'),
            ('maintenance_requests', 'completion_notes')
          )`,
    );
    expect(columns.rows).toHaveLength(7);
    const indexes = await pool.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes
        WHERE schemaname = current_schema()
          AND indexname IN (
            'leases_unit_active_notice_uniq',
            'property_staff_assignments_property_staff_uniq',
            'payments_tenant_unit_period_non_failed_uniq'
          )`,
    );
    expect(indexes.rows.map((row) => row.indexname).sort()).toEqual([
      "leases_unit_active_notice_uniq",
      "payments_tenant_unit_period_non_failed_uniq",
      "property_staff_assignments_property_staff_uniq",
    ]);
    const constraints = await pool.query<{ definition: string }>(
      `SELECT pg_get_constraintdef(c.oid) AS definition
         FROM pg_constraint c
         JOIN pg_class t ON t.oid = c.conrelid
         JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = current_schema()
          AND t.relname = 'maintenance_requests'
          AND c.contype = 'c'
          AND pg_get_constraintdef(c.oid) LIKE '%scheduled%'
          AND pg_get_constraintdef(c.oid) LIKE '%completed%'`,
    );
    expect(constraints.rows).toHaveLength(1);
  });
});