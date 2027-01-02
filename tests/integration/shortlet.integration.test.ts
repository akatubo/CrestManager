import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { eq } from "drizzle-orm";
import { db, pool } from "../../server/db";
import { hashPassword } from "../../server/auth";
import { createApp } from "../../server/index";
import { isCalendarUrl, parseCalendar } from "../../server/ical";
import { addDays, lagosDate } from "../../shared/rent";
import { dayName, quote } from "../../shared/shortlet";
import { bookingNights, bookings, calendarFeeds, ledgerEntries, maintenanceRequests, notifications, properties, propertyStaffAssignments, units, users, type User } from "../../shared/schema";

vi.mock("../../server/mailer", () => ({ isEmailConfigured: () => true, deliverEmail: vi.fn().mockResolvedValue(undefined) }));

const PASSWORD = "integration-password";
let app: Awaited<ReturnType<typeof createApp>>["app"];
let hash = "";
type Client = Awaited<ReturnType<typeof signIn>>;
let manager: Client, landlord: Client, staff: Client, tenant: Client, outsider: Client;

async function signIn(id: string) {
  const client = request.agent(app);
  await client.post("/api/login").send({ email: `${id}@shortlet.invalid`, password: PASSWORD }).expect(200);
  return client;
}

const today = lagosDate();
const day = (n: number) => addDays(today, n);
const B = "/api/shortlets/bookings";
const settings = { nightlyRate: "100000", weeklyRate: "", weekendRate: "", cleaningFee: "20000", cleaningFeeTo: "manager", deposit: "50000", minNights: 1, maxGuests: 4, checkInTime: "14:00", checkOutTime: "11:00", cleanerId: "staff" };
const configure = (over: Record<string, unknown> = {}) => manager.put("/api/shortlets/units/u/settings").send({ ...settings, ...over });
const book = (from: number, to: number, over: Record<string, unknown> = {}, client = manager) =>
  client.post(B).send({ unitId: "u", kind: "guest", guestName: "Ada", guests: 2, checkIn: day(from), checkOut: day(to), ...over });
const booked = async (from: number, to: number, over: Record<string, unknown> = {}) => (await book(from, to, over).expect(201)).body.id as string;
const act = (id: string, action: string, client = manager) => client.post(`${B}/${id}/status`).send({ action });
const money = (id: string, body: Record<string, unknown>, client = manager) => client.post(`${B}/${id}/money`).send({ paidOn: today, method: "bank_transfer", ...body });
const show = async (id: string) => (await manager.get(`${B}/${id}`).expect(200)).body;
const owes = async () => (await manager.get("/api/balances").expect(200)).body[0].managerOwes;
const entries = async () => (await db.select().from(ledgerEntries).orderBy(ledgerEntries.position)).map((row) => `${row.kind} ${row.amount} ${row.managerOwes}`);
async function agree(over: Record<string, unknown> = {}) {
  const { body } = await manager.post("/api/agreements").send({ counterpartyId: "landlord", startDate: "2020-01-01", defaultCollector: "manager", shortletFeePercent: "10", ...over }).expect(201);
  await landlord.post(`/api/agreements/${body.id}/decision`).send({ confirm: true }).expect(200);
}

beforeAll(async () => {
  hash = await hashPassword(PASSWORD);
  process.env.CRON_SECRET = "cron-secret";
  ({ app } = await createApp());
});
beforeEach(async () => {
  await pool.query("TRUNCATE TABLE auth_throttle, session, users CASCADE");
  const person = (id: string, role: User["role"]) => ({ id, name: id, email: `${id}@shortlet.invalid`, role, password: hash, kycStatus: "approved" as const });
  await db.insert(users).values([person("landlord", "landlord"), person("manager", "property_manager"), person("outsider", "property_manager"), person("tenant", "tenant"), person("staff", "maintenance_staff")]);
  await db.insert(properties).values([
    { id: "p", name: "P", address: "A", region: "Lagos", ownerId: "landlord", managerId: "manager" },
    { id: "own", name: "Own", address: "A", region: "Lagos", ownerId: "landlord" },
  ]);
  await db.insert(units).values([
    { id: "u", propertyId: "p", unitNumber: "1", type: "apartment", rentAmount: "100000", rentalType: "shortlet" },
    { id: "rent", propertyId: "p", unitNumber: "2", type: "apartment", rentAmount: "1000" },
    { id: "ownu", propertyId: "own", unitNumber: "1", type: "apartment", rentAmount: "100000", rentalType: "shortlet" },
  ]);
  await db.insert(propertyStaffAssignments).values({ propertyId: "p", staffId: "staff" });
  [manager, landlord, staff, tenant, outsider] = await Promise.all(["manager", "landlord", "staff", "tenant", "outsider"].map(signIn));
  await configure().expect(200);
});
afterEach(() => { vi.unstubAllGlobals(); });
afterAll(() => pool.end());

describe("prices and rules", () => {
  it("uses weekly and weekend rates", () => {
    const rates = { nightly: "100", weekly: "600", weekend: "150" };
    expect(quote(rates, "2026-06-01", "2026-06-05")).toBe("400.00"); // Monday to Friday
    expect(quote(rates, "2026-06-05", "2026-06-08")).toBe("400.00"); // Friday, Saturday, Sunday nights
    expect(quote(rates, "2026-06-01", "2026-06-10")).toBe("800.00"); // a week and two nights
    expect(quote({ nightly: "100.10" }, "2026-06-01", "2026-06-10")).toBe("900.90");
  });
  it("applies the unit's price, limits and cleaner rules", async () => {
    const { body } = await book(1, 4).expect(201);
    expect(body).toMatchObject({ accommodation: "300000.00", cleaningFee: "20000.00", deposit: "50000.00", source: "direct" });
    await configure({ minNights: 3 }).expect(200);
    await book(10, 12).expect(400);
    await book(10, 13, { guests: 5 }).expect(400);
    await book(13, 13).expect(400);
    await book(10, 13, { guestName: "" }).expect(400);
    await configure({ cleanerId: "tenant" }).expect(400);
    await configure({ nightlyRate: "0" }).expect(400);
  });
  it("keeps other people and other kinds of unit out", async () => {
    const id = await booked(1, 2);
    await outsider.get(`${B}/${id}`).expect(404);
    await outsider.get("/api/shortlets/units/u/settings").expect(404);
    await act(id, "cancel", outsider).expect(404);
    await book(5, 6, {}, outsider).expect(404);
    await tenant.get(`${B}/${id}`).expect(403);
    await staff.get(`/api/shortlets/calendar?from=${today}&to=${day(30)}`).expect(403);
    await request(app).get(`${B}/${id}`).expect(401);
    await book(5, 6, { unitId: "rent" }).expect(409);
    expect((await outsider.get(`/api/shortlets/calendar?from=${today}&to=${day(30)}`).expect(200)).body.units).toEqual([]);
  });
});

describe("dates", () => {
  it("never double books, even at the same moment", async () => {
    const results = await Promise.all([1, 2, 3, 4, 5].map(() => book(2, 5)));
    expect(results.map((result) => result.status).sort()).toEqual([201, 409, 409, 409, 409]);
    expect(await db.select().from(bookingNights)).toHaveLength(3);
    expect(await db.select().from(bookings)).toHaveLength(1);
    const clash = await book(4, 6).expect(409);
    expect(clash.body.error).toContain(dayName(day(4)));
    await book(5, 6).expect(201); // same-day changeover
    await book(1, 2).expect(201);
  });
  it("blocks dates, moves bookings and frees dates again", async () => {
    await manager.post(B).send({ unitId: "u", kind: "block", checkIn: day(10), checkOut: day(12), notes: "Painting" }).expect(201);
    const id = await booked(5, 8);
    await manager.patch(`${B}/${id}`).send({ checkOut: day(11) }).expect(409);
    expect((await show(id)).booking.checkOut).toBe(day(8));
    expect(await db.select().from(bookingNights).where(eq(bookingNights.bookingId, id))).toHaveLength(3);
    await manager.patch(`${B}/${id}`).send({ checkIn: day(6), checkOut: day(10), notes: "" }).expect(200);
    await act(id, "cancel").expect(200);
    await act(id, "cancel").expect(409);
    await manager.patch(`${B}/${id}`).send({ notes: "x" }).expect(409);
    await book(5, 10).expect(201);
  });
  it("stops a unit with bookings from changing type", async () => {
    const id = await booked(1, 3);
    await manager.patch("/api/units/u").send({ rentalType: "tenancy" }).expect(409);
    await act(id, "cancel").expect(200);
    await manager.patch("/api/units/u").send({ rentalType: "tenancy" }).expect(200);
  });
});

describe("arrivals, departures and cleaning", () => {
  it("creates a cleaning job and holds the next guest until it is done", async () => {
    const id = await booked(0, 3);
    await act(await booked(3, 4), "check_in").expect(409); // not today
    await act(id, "check_out").expect(409);
    await act(id, "check_in").expect(200);
    await act(id, "cancel").expect(409);
    expect((await db.select().from(units).where(eq(units.id, "u")))[0].status).toBe("occupied");
    // The guest leaves on arrival day: the first night stays used, the rest are free.
    const { body } = await act(id, "check_out").expect(200);
    expect(body.checkOut).toBe(day(1));
    await db.delete(bookingNights).where(eq(bookingNights.bookingId, id));
    const next = await booked(0, 2);
    expect((await act(next, "check_in").expect(409)).body.error).toContain("cleaned");
    const [job] = await db.select().from(maintenanceRequests);
    expect(job).toMatchObject({ bookingId: id, assignedTo: "staff", category: "cleaning", location: "P, A, Lagos" });
    expect(await db.select().from(notifications).where(eq(notifications.userId, "staff"))).toHaveLength(1);
    const calendar = async () => (await manager.get(`/api/shortlets/calendar?from=${today}&to=${day(30)}`).expect(200)).body;
    expect((await calendar()).units[0].ready).toBe(false);
    await manager.post("/api/shortlets/units/u/ready").expect(200);
    expect((await calendar()).units[0].ready).toBe(true);
    await act(next, "check_in").expect(200);
  });
  it("lets the cleaner finish the job from their own screen", async () => {
    const id = await booked(0, 1);
    await act(id, "check_in").expect(200);
    await act(id, "check_out").expect(200);
    const [job] = await db.select().from(maintenanceRequests);
    await staff.patch(`/api/maintenance/${job.id}`).send({ status: "in_progress" }).expect(200);
    await staff.patch(`/api/maintenance/${job.id}`).send({ status: "completed", completionNotes: "Clean" }).expect(200);
    expect((await manager.get(`/api/shortlets/calendar?from=${today}&to=${day(30)}`).expect(200)).body.units[0].ready).toBe(true);
  });
  it("records a no-show only once the guest is due", async () => {
    const later = await booked(3, 4), now = await booked(0, 2);
    await act(later, "no_show").expect(409);
    await act(now, "no_show").expect(200);
    await book(0, 2).expect(201);
  });
});

describe("money", () => {
  it("follows part payments when the manager collects", async () => {
    await agree();
    const id = await booked(1, 4);
    await money(id, { type: "payment", stay: "100000" }).expect(201);
    expect(await owes()).toBe("90000.00");
    await money(id, { type: "payment", stay: "220001" }).expect(409);
    await money(id, { type: "payment", stay: "220000", deposit: "50000" }).expect(201);
    // 300,000 less 10%. The manager keeps the cleaning fee; the deposit is the guest's.
    expect(await owes()).toBe("270000.00");
    expect(await entries()).toEqual(["income 100000.00 100000.00", "percent_fee 10000.00 -10000.00", "income 200000.00 200000.00", "manager_cleaning 20000.00 0.00", "percent_fee 20000.00 -20000.00"]);
    expect((await show(id)).totals).toMatchObject({ due: "0.00", depositHeld: "50000.00", depositDue: "0.00" });
    const { body } = await manager.get(`/api/statement?counterpartyId=landlord&from=${today}&to=${today}`).expect(200);
    expect(body).toMatchObject({ closing: "270000.00", totals: { income: "300000.00", fees: "30000.00" } });
  });
  it("follows the landlord as collector, and a cleaning fee that goes to them", async () => {
    await agree({ defaultCollector: "landlord" });
    const first = await booked(1, 2);
    await money(first, { type: "payment", stay: "120000" }).expect(201);
    expect(await owes()).toBe("-30000.00"); // 10,000 fee and 20,000 cleaning owed to the manager
    await configure({ cleaningFeeTo: "landlord" }).expect(200);
    await money(await booked(3, 4), { type: "payment", stay: "120000" }).expect(201);
    expect(await owes()).toBe("-40000.00");
  });
  it("charges a fixed fee once per booking", async () => {
    await agree({ shortletFeePercent: "0", shortletFeeFixed: "5000" });
    const id = await booked(1, 3);
    await money(id, { type: "payment", stay: "50000" }).expect(201);
    await money(id, { type: "payment", stay: "50000" }).expect(201);
    expect(await owes()).toBe("95000.00");
    await money(id, { type: "refund", amount: "100000", reason: "Plans changed" }, landlord).expect(201);
    expect(await owes()).toBe("0.00");
    const refund = (await show(id)).money.find((row: any) => row.type === "refund");
    await landlord.post(`/api/shortlets/money/${refund.id}/reverse`).send({ reason: "Wrong booking" }).expect(200);
    expect(await owes()).toBe("95000.00");
  });
  it("makes a manager's refund wait for the landlord", async () => {
    await agree();
    const id = await booked(1, 4);
    await money(id, { type: "payment", stay: "320000" }).expect(201);
    const { body: refund } = await money(id, { type: "refund", amount: "310000", reason: "Power cut" }).expect(201);
    expect(refund.status).toBe("pending");
    expect(await owes()).toBe("270000.00");
    await money(id, { type: "refund", amount: "10001", reason: "Too much" }).expect(409);
    const decide = (client: Client, approve = true) => client.post(`/api/shortlets/money/${refund.id}/decision`).send({ approve });
    await decide(manager).expect(403);
    await decide(outsider).expect(404);
    const results = await Promise.all([decide(landlord), decide(landlord)]);
    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
    expect(await owes()).toBe("0.00");
    const { totals } = await show(id);
    expect(totals).toMatchObject({ due: "0.00", refundable: "10000.00", accommodationNet: "0.00", cleaningNet: "10000.00" });
    await manager.post(`/api/shortlets/money/${refund.id}/reverse`).send({ reason: "Undo it" }).expect(403);
  });
  it("returns deposits freely but asks before keeping any", async () => {
    await agree();
    const id = await booked(1, 2);
    await money(id, { type: "payment", deposit: "50000" }).expect(201);
    expect(await entries()).toEqual([]);
    await money(id, { type: "settle_deposit", keep: "20000" }).expect(400);
    const { body: kept } = await money(id, { type: "settle_deposit", keep: "20000", reason: "Broken lamp" }).expect(201);
    expect(kept.status).toBe("pending");
    expect((await show(id)).totals).toMatchObject({ depositHeld: "20000.00", depositFree: "0.00" });
    await money(id, { type: "settle_deposit" }).expect(409);
    await landlord.post(`/api/shortlets/money/${kept.id}/decision`).send({ approve: true }).expect(200);
    expect(await entries()).toEqual(["deposit_kept 20000.00 20000.00"]); // no fee
    const other = await booked(3, 4);
    await money(other, { type: "payment", deposit: "50000" }).expect(201);
    await money(other, { type: "settle_deposit" }).expect(201);
    expect((await show(other)).totals).toMatchObject({ depositHeld: "0.00", depositDue: "0.00" });
  });
  it("lets a rejected or withdrawn request be tried again", async () => {
    const id = await booked(1, 2);
    await money(id, { type: "payment", stay: "120000", deposit: "50000" }).expect(201);
    const { body: kept } = await money(id, { type: "settle_deposit", keep: "50000", reason: "Stain" }).expect(201);
    await landlord.post(`/api/shortlets/money/${kept.id}/decision`).send({ approve: false, reason: "Old stain" }).expect(200);
    const { body: refund } = await money(id, { type: "refund", amount: "1000", reason: "Mistake" }).expect(201);
    await manager.post(`/api/shortlets/money/${refund.id}/decision`).send({ approve: false }).expect(200);
    expect((await show(id)).totals).toMatchObject({ depositFree: "50000.00", refundable: "120000.00" });
  });
  it("reverses a mistake without leaving anything behind", async () => {
    await agree();
    const id = await booked(1, 4);
    await money(id, { type: "payment", stay: "320000" }).expect(201);
    const payment = (await show(id)).money[0];
    const reverse = () => manager.post(`/api/shortlets/money/${payment.id}/reverse`).send({ reason: "Typed twice" });
    await money(id, { type: "refund", amount: "1", reason: "Goodwill" }, landlord).expect(201);
    await reverse().expect(409);
    const refund = (await show(id)).money.find((row: any) => row.type === "refund");
    await landlord.post(`/api/shortlets/money/${refund.id}/reverse`).send({ reason: "Not needed" }).expect(200);
    await reverse().expect(200);
    await reverse().expect(409);
    expect(await owes()).toBe("0.00");
    expect((await show(id)).totals.due).toBe("320000.00");
  });
  it("works for a landlord with no manager", async () => {
    const { body } = await book(1, 3, { unitId: "ownu", cleaningFee: "10000" }, landlord).expect(201);
    await money(body.id, { type: "payment", stay: "210000" }, landlord).expect(201);
    expect(await entries()).toEqual(["income 200000.00 0.00", "cleaning 10000.00 0.00"]);
  });
  it("takes no more payments on a cancelled booking but still allows a refund", async () => {
    const id = await booked(1, 2);
    await money(id, { type: "payment", stay: "60000" }).expect(201);
    await act(id, "cancel").expect(200);
    await money(id, { type: "payment", stay: "1" }).expect(409);
    await money(id, { type: "refund", amount: "60000", reason: "Cancelled" }, landlord).expect(201);
  });
});

describe("reports", () => {
  it("counts nights, rates and income by unit and source", async () => {
    await agree();
    const id = await booked(0, 4);
    await money(id, { type: "payment", stay: "420000" }).expect(201);
    await booked(5, 6, { source: "airbnb", accommodation: "50000" });
    await manager.post(B).send({ unitId: "u", kind: "block", checkIn: day(8), checkOut: day(10) }).expect(201);
    const { body } = await manager.get(`/api/shortlets/reports?from=${today}&to=${day(11)}`).expect(200);
    expect(body.total).toMatchObject({ nights: 5, stays: 2, available: 10, occupancy: 50, averageRate: "90000.00", income: "400000.00" });
    expect(body.bySource.map((row: any) => [row.source, row.nights, row.income])).toEqual([["direct", 4, "400000.00"], ["airbnb", 1, "0.00"]]);
    // A stay that crosses the period counts only the nights inside it.
    const part = (await manager.get(`/api/shortlets/reports?from=${today}&to=${day(1)}`).expect(200)).body.total;
    expect(part).toMatchObject({ nights: 2, available: 2, occupancy: 100, averageRate: "100000.00" });
    await money(id, { type: "refund", amount: "100000", reason: "Noise" }, landlord).expect(201);
    expect((await manager.get(`/api/shortlets/reports?from=${today}&to=${day(1)}`).expect(200)).body.total.averageRate).toBe("75000.00");
    const summary = (await manager.get("/api/financial-summary").expect(200)).body;
    expect(summary.totals.collectedRent).toBe(300000);
    expect(summary.occupancy.occupiedUnits).toBe(1);
  });
});

describe("Airbnb and Booking.com calendars", () => {
  const AIRBNB = "https://www.airbnb.com/calendar/ical/1.ics?s=abc", BOOKING = "https://ical.booking.com/v1/export?t=abc";
  const ics = (...events: [string, number, number, string][]) => ["BEGIN:VCALENDAR", ...events.flatMap(([uid, from, to, summary]) => [
    "BEGIN:VEVENT", `UID:${uid}`, `DTSTART;VALUE=DATE:${day(from).replaceAll("-", "")}`, `DTEND;VALUE=DATE:${day(to).replaceAll("-", "")}`, `SUMMARY:${summary}`,
    "DESCRIPTION:Reservation URL: https://www.airbnb.com/hosting/reser", " vations/details/HMABC123", "END:VEVENT",
  ]), "END:VCALENDAR"].join("\r\n");
  let remote = ics();
  const connect = (source: string, importUrl: string) => manager.post("/api/shortlets/units/u/feeds").send({ source, importUrl });
  const list = async () => (await db.select().from(bookings).orderBy(bookings.checkIn)).map((row) => `${row.kind} ${row.status} ${row.checkIn} ${row.checkOut}`);
  const sync = async (text: string) => {
    remote = text;
    await db.update(calendarFeeds).set({ lastTriedAt: null });
    return (await request(app).get("/api/cron/calendars").set("Authorization", "Bearer cron-secret").expect(200)).body;
  };
  beforeEach(() => {
    remote = ics();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(remote)));
  });

  it("only accepts links to those sites", async () => {
    for (const url of ["http://www.airbnb.com/a.ics", "https://airbnb.com.evil.test/a.ics", "https://evil.test/airbnb.com", "https://x@airbnb.com/a", "https://airbnb.com:8443/a", "https://169.254.169.254/"]) {
      expect(isCalendarUrl("airbnb", url)).toBe(false);
    }
    expect(isCalendarUrl("airbnb", "https://www.airbnb.co.uk/calendar/ical/1.ics")).toBe(true);
    await connect("airbnb", "https://evil.test/a.ics").expect(400);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 302, headers: { location: "http://169.254.169.254/" } })));
    expect((await connect("airbnb", AIRBNB).expect(201)).body.lastError).toContain("another site");
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(() => parseCalendar("airbnb", "<html>Sign in</html>")).toThrow();
    await request(app).get("/api/cron/calendars").expect(401);
  });

  it("brings bookings in, moves them, and cancels those that disappear", async () => {
    remote = ics(["a", 2, 5, "Reserved"], ["b", 7, 9, "Airbnb (Not available)"], ["old", -9, -5, "Reserved"]);
    await connect("airbnb", AIRBNB).expect(201);
    expect(await list()).toEqual([`guest booked ${day(2)} ${day(5)}`, `block booked ${day(7)} ${day(9)}`]);
    const [row] = await db.select().from(bookings).where(eq(bookings.kind, "guest"));
    expect(row.sourceReference).toBe("HMABC123");
    await manager.patch(`${B}/${row.id}`).send({ guestName: "Bola", accommodation: "250000" }).expect(200);
    await manager.patch(`${B}/${row.id}`).send({ checkOut: day(6) }).expect(409);
    await sync(ics(["a", 2, 6, "Reserved"]));
    expect(await list()).toEqual([`guest booked ${day(2)} ${day(6)}`, `block cancelled ${day(7)} ${day(9)}`]);
    expect((await show(row.id)).booking.guestName).toBe("Bola");
    // A broken answer must never look like "every booking was cancelled".
    expect(await sync("<html>Error</html>")).toEqual({ synced: 0, failed: 1 });
    expect((await list())[0]).toContain("booked");
    await sync(ics());
    expect((await list())[0]).toContain("cancelled");
    await sync(ics(["a", 2, 6, "Reserved"]));
    expect((await list())[0]).toContain("guest booked");
    // Cancelled by a person here: the site doesn't bring it back.
    await act(row.id, "cancel").expect(200);
    await sync(ics(["a", 2, 6, "Reserved"]));
    expect((await list())[0]).toContain("cancelled");
  });

  it("warns once about an overlap and keeps the first booking", async () => {
    await booked(2, 5);
    await connect("airbnb", AIRBNB).expect(201);
    await sync(ics(["a", 4, 6, "Reserved"], ["ok", 10, 11, "Reserved"]));
    await sync(ics(["a", 4, 6, "Reserved"], ["ok", 10, 11, "Reserved"]));
    expect(await list()).toEqual([`guest booked ${day(2)} ${day(5)}`, `guest booked ${day(10)} ${day(11)}`]);
    expect((await db.select().from(calendarFeeds))[0].conflicts).toHaveLength(1);
    const alerts = await db.select().from(notifications).where(eq(notifications.userId, "manager"));
    expect(alerts.filter((row) => row.title === "Possible double booking")).toHaveLength(1);
  });

  it("links a booking already typed in, and ignores our own dates coming back", async () => {
    const typed = await booked(2, 5, { source: "airbnb" }), direct = await booked(6, 8);
    remote = ics(["a", 2, 5, "Reserved"], ["echo", 6, 8, "Airbnb (Not available)"]);
    await connect("airbnb", AIRBNB).expect(201);
    expect(await list()).toHaveLength(2);
    expect((await show(typed)).booking.externalUid).toBe("a");
    remote = ics(["echo2", 6, 8, "CLOSED - Not available"]);
    await connect("booking_com", BOOKING).expect(201);
    expect(await list()).toHaveLength(2);
    expect((await show(direct)).booking.externalUid).toBeNull();
  });

  it("shares dates only, and never a site's own dates with itself", async () => {
    await booked(20, 22);
    remote = ics(["a", 2, 5, "Reserved"], ["closed", 7, 9, "Airbnb (Not available)"]);
    const airbnb = (await connect("airbnb", AIRBNB).expect(201)).body;
    remote = ics();
    const booking = (await connect("booking_com", BOOKING).expect(201)).body;
    const read = async (token: string) => (await request(app).get(`/api/calendar/${token}.ics`).expect(200).expect("Content-Type", /text\/calendar/)).text;
    const starts = (text: string) => Array.from(text.matchAll(/DTSTART;VALUE=DATE:(\d+)/g)).map((match) => match[1]).sort();
    const compact = (n: number) => day(n).replaceAll("-", "");
    expect(starts(await read(airbnb.exportToken))).toEqual([compact(20)]);
    expect(starts(await read(booking.exportToken))).toEqual([compact(2), compact(20)]);
    expect(await read(booking.exportToken)).not.toContain("Ada");
    await request(app).get(`/api/calendar/${"0".repeat(48)}.ics`).expect(404);
    await outsider.delete(`/api/shortlets/feeds/${airbnb.id}`).expect(404);
    await manager.delete(`/api/shortlets/feeds/${airbnb.id}`).expect(200);
    await request(app).get(`/api/calendar/${airbnb.exportToken}.ics`).expect(404);
    expect((await manager.get(`/api/shortlets/calendar?from=${today}&to=${day(30)}`).expect(200)).text).not.toContain(booking.exportToken);
  });
});
