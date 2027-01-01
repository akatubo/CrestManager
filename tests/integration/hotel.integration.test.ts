import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { crc32, deflateRawSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { db, pool } from "../../server/db";
import { hashPassword } from "../../server/auth";
import { createApp } from "../../server/index";
import { readSheets } from "../../client/src/lib/spreadsheet";
import { checkDay, measure, nairaText, readDelimited, readNumber, readReport, totalDays, type Category, type DayFigures, type Ledgers, type ManagerFigures, type Transaction } from "../../shared/hotel";
import { addDays, addMonths, lagosDate } from "../../shared/rent";
import { hotelCodes, hotelDays, hotelPayouts, ledgerEntries, notifications, properties, units, users, type User } from "../../shared/schema";

vi.mock("../../server/mailer", () => ({ isEmailConfigured: () => true, deliverEmail: vi.fn().mockResolvedValue(undefined) }));

// The layout of the three Opera reports, with made-up figures.
const MANAGER = [["Metric / KPI", "Today", "Month-to-Date (MTD)", "Year-to-Date (YTD)"], ["Total Physical Rooms", "100.0", "100.0", "100.0"], ["Out of Order (OOO) Rooms", "4.0", "4.0", "4.0"],
  ["Rooms Occupied", "72.0", "700.0", "9000.0"], ["Occupancy % (Available Rooms)", "0.75", "0.7", "0.7"], ["Room Revenue", "3600000.0", "35000000.0", "1.0"], ["Average Daily Rate (ADR)", "50000.0", "1.0", "1.0"], ["RevPAR", "37500.0", "1.0", "1.0"],
  ["Arrivals / Departures / Stayovers", "20 / 15 / 52", "1 / 1 / 1", "1 / 1 / 1"], ["No-Shows / Cancellations", "1 / 3", "1 / 1", "1 / 1"]];
const TRANSACTIONS = [["Trn. Code", "Description", "Debit / Revenue", "Credit / Payment", "Net Movement"], ["1000.0", "Transient Room Revenue", "3600000.0", "0.0", "3600000.0"], ["2100.0", "Restaurant Food & Beverage", "400000.5", "0.0", "400000.5"],
  ["8100.0", "VAT (7.5%)", "300000.04", "0.0", "300000.04"], ["9000.0", "Cash Settlement", "0.0", "-1,000,000.00", "-1,000,000.00"], ["9100.0", "Direct Bill (Transfer to AR)", "0.0", "-500,000.00", "-500,000.00"], ["TOTAL", "Net Daily Activity", "4300000.54", "-1,500,000.00", "2800000.54"]];
const LEDGER = [["Ledger Name", "Opening Balance", "Today's Debits", "Today's Credits", "Closing Balance"], ["Guest Ledger (In-House)", "100000.0", "4300000.54", "-1,500,000.00", "2900000.54"], ["Accounts Receivable (AR)", "800000.0", "500000.0", "-100,000.00", "1200000.0"],
  ["Deposit Ledger", "-200,000.00", "50000.0", "-70,000.00", "-220,000.00"], ["Package Ledger", "0.0", "0.0", "0.0", "0.0"]];
const edit = (sheet: string[][], row: number, column: number, value: string) => sheet.map((cells, i) => (i === row ? cells.map((cell, j) => (j === column ? value : cell)) : cells));
const CATEGORIES: Record<string, Category> = { 1000: "room", 2100: "food", 8100: "tax", 9000: "cash", 9100: "company" };
const codes = Object.entries(CATEGORIES).map(([code, category]) => ({ code, category }));
const managerOf = (sheet = MANAGER) => (readReport(sheet) as { manager: ManagerFigures }).manager;
const transactions = (readReport(TRANSACTIONS) as { transactions: Transaction[] }).transactions;
const ledgers = (readReport(LEDGER) as { ledgers: Ledgers }).ledgers;

/** A real .xlsx: a zip of XML, compressed the way Excel and Google Sheets do. */
function xlsx(sheets: string[][][]) {
  const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const strings: string[] = [];
  const cell = (text: string, row: number, column: number) => {
    const at = `r="${String.fromCharCode(65 + column)}${row + 1}" s="1"`;
    return text === "" ? `<c ${at}/>` : /^-?\d+(\.\d+)?$/.test(text) ? `<c ${at}><v>${text}</v></c>` : `<c ${at} t="s"><v>${strings.push(text) - 1}</v></c>`;
  };
  const files: [string, string][] = sheets.map((rows, i) => [`xl/worksheets/sheet${i + 1}.xml`, `<worksheet><sheetData>${rows.map((row, r) => `<row r="${r + 1}">${row.map((text, c) => cell(text, r, c)).join("")}</row>`).join("")}</sheetData></worksheet>`]);
  files.push(["xl/workbook.xml", `<workbook><sheets>${sheets.map((_, i) => `<sheet state="visible" name="S${i}" sheetId="${i + 1}" r:id="rId${i + 5}"/>`).join("")}</sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `<Relationships>${sheets.map((_, i) => `<Relationship Id="rId${i + 5}" Type="x" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>`],
    ["xl/sharedStrings.xml", `<sst>${strings.map((text) => `<si><t>${escape(text)}</t></si>`).join("")}</sst>`]);
  const local: Buffer[] = [], central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of files) {
    const data = deflateRawSync(Buffer.from(text)), head = Buffer.alloc(30), entry = Buffer.alloc(46);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(8, 8); head.writeUInt32LE(crc32(text), 14); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(text.length, 22); head.writeUInt16LE(name.length, 26);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(data.length, 20); entry.writeUInt16LE(name.length, 28); entry.writeUInt32LE(offset, 42);
    local.push(head, Buffer.from(name), data); central.push(entry, Buffer.from(name)); offset += 30 + name.length + data.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return new Blob([Buffer.concat([...local, directory, end])]);
}

describe("reading the hotel's reports", () => {
  it("reads all three, from Excel or CSV", async () => {
    const sheets = await readSheets(xlsx([MANAGER, TRANSACTIONS, LEDGER]));
    const csv = (rows: string[][]) => new Blob([rows.map((row) => row.map((cell) => `"${cell}"`).join(",")).join("\r\n")]);
    for (const [a, b] of [[sheets[0], MANAGER], [sheets[1], TRANSACTIONS], [sheets[2], LEDGER]]) {
      expect(readReport(a)).toEqual(readReport(b));
      expect(readReport((await readSheets(csv(b)))[0])).toEqual(readReport(b));
    }
    expect(readReport(MANAGER)).toEqual({ kind: "manager", problems: [], manager: { rooms: 100, outOfOrder: 4, sold: 72, roomRevenue: "3600000.00", arrivals: 20, departures: 15, stayovers: 52, noShows: 1, cancellations: 3 } });
    expect(transactions[0]).toEqual({ code: "1000", description: "Transient Room Revenue", debit: "3600000.00", credit: "0.00" });
    expect(transactions).toHaveLength(5);
    expect(transactions[3].credit).toBe("-1000000.00");
    expect(ledgers.deposit).toEqual({ opening: "-200000.00", debits: "50000.00", credits: "-70000.00", closing: "-220000.00" });
  });
  it("copes with titles above the table, other separators and unsigned credits", () => {
    expect(readReport([["Grand Hotel"], ["Business date", "1 Jan 2027"], [], ...MANAGER]).kind).toBe("manager");
    expect(readDelimited('a\tb\n"x ""y""\tz"\t2')).toEqual([["a", "b"], ['x "y"\tz', "2"]]);
    expect(readDelimited("a;b\n1,5;2")).toEqual([["a", "b"], ["1,5", "2"]]);
    const unsigned = TRANSACTIONS.map((row, i) => (i ? row.map((cell, j) => (j === 3 ? cell.replace("-", "") : cell)) : row));
    expect((readReport(unsigned) as any).transactions).toEqual(transactions);
  });
  it("reads amounts however they are written", () => {
    expect(["1,450.00", "-1,450.00", "(1,450.00)", "₦1,450", "1167.7900000000002", "", "n/a", "1/4", "1e15"].map(readNumber)).toEqual([1450, -1450, -1450, 1450, 1167.7900000000002, null, null, null, null]);
  });
  it("points out figures that don't add up, and refuses what it can't read", async () => {
    expect((readReport(edit(MANAGER, 4, 1, "0.5")) as any).problems).toEqual(["The report's occupancy doesn't match its room figures"]);
    expect((readReport(edit(MANAGER, 4, 1, "75%")) as any).problems).toEqual([]);
    expect((readReport(edit(TRANSACTIONS, 6, 2, "5")) as any).problems).toHaveLength(1);
    expect(() => readReport(edit(TRANSACTIONS, 1, 2, "lots"))).toThrow("isn't an amount");
    expect(() => readReport(edit(MANAGER, 5, 0, "Something else"))).toThrow("room revenue");
    expect(() => readReport([["Name", "Phone"], ["Ada", "080"]])).toThrow("isn't a report");
    await expect(readSheets(new Blob(["%PDF-1.7"]))).rejects.toThrow("PDF");
    await expect(readSheets(new Blob(["<?xml version='1.0'?><a/>"]))).rejects.toThrow("XML");
    await expect(readSheets(new Blob([new Uint8Array([0x50, 0x4b, 3, 4, 0, 0])]))).rejects.toThrow("damaged");
    await expect(readSheets(new Blob([new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])]))).rejects.toThrow(".xlsx");
  });
  it("measures occupancy and rates as Opera does", () => {
    expect(measure({ available: 148, sold: 118, roomRevenue: BigInt(1245000) })).toEqual({ occupancy: 79.7, adr: "105.51", revpar: "84.12" });
    expect(measure({ available: 0, sold: 0, roomRevenue: BigInt(0) })).toEqual({ occupancy: 0, adr: "0.00", revpar: "0.00" });
    const day: DayFigures = { day: "2027-01-01", ...managerOf(), transactions, ledgers }, categories = new Map(Object.entries(CATEGORIES));
    expect(checkDay(day, categories)).toEqual([]);
    expect(totalDays([day, { ...day, transactions: null }], categories)).toMatchObject({ days: 2, withTransactions: 1, revenue: "7600000.50", tax: "300000.04", food: "400000.50", payments: { cash: "1000000.00", company: "500000.00", card: "0.00" } });
  });
});

const PASSWORD = "integration-password";
let app: Awaited<ReturnType<typeof createApp>>["app"];
let hash = "";
type Client = Awaited<ReturnType<typeof signIn>>;
let manager: Client, landlord: Client, tenant: Client, outsider: Client;
async function signIn(id: string) {
  const client = request.agent(app);
  await client.post("/api/login").send({ email: `${id}@hotel.invalid`, password: PASSWORD }).expect(200);
  return client;
}

const today = lagosDate(), day = (n: number) => addDays(today, n);
const full = () => ({ manager: managerOf(), transactions, ledgers, codes });
const save = (n: number, body: object = full(), client = manager, id = "h") => client.put(`/api/hotels/${id}/days/${day(n)}`).send(body);
const simple = (roomRevenue: string, sold = 50) => ({ manager: { rooms: 100, outOfOrder: 0, sold, roomRevenue } });
const payout = (over: object = {}, client = manager, id = "h") => client.post(`/api/hotels/${id}/payouts`).send({ periodFrom: day(-10), periodTo: day(-5), paidOn: today, revenue: "1000000", deductions: "200000", deductionsNote: "Running costs", ...over });
const view = async (client = manager, date = today) => (await client.get(`/api/hotels/h?month=${date.slice(0, 7)}`).expect(200)).body;
const owes = async () => (await manager.get("/api/balances").expect(200)).body[0].managerOwes;
const entries = async () => (await db.select().from(ledgerEntries).orderBy(ledgerEntries.position)).map((row) => `${row.kind} ${row.amount} ${row.managerOwes}`);
async function agree(over: object = {}) {
  const { body } = await manager.post("/api/agreements").send({ counterpartyId: "landlord", startDate: "2020-01-01", defaultCollector: "manager", ...over }).expect(201);
  await landlord.post(`/api/agreements/${body.id}/decision`).send({ confirm: true }).expect(200);
}

beforeAll(async () => {
  hash = await hashPassword(PASSWORD);
  process.env.CRON_SECRET = "cron-secret";
  ({ app } = await createApp());
});
beforeEach(async () => {
  await pool.query("TRUNCATE TABLE auth_throttle, session, rent_reminders, users CASCADE");
  const person = (id: string, role: User["role"]) => ({ id, name: id, email: `${id}@hotel.invalid`, role, password: hash, kycStatus: "approved" as const });
  await db.insert(users).values([person("landlord", "landlord"), person("manager", "property_manager"), person("outsider", "property_manager"), person("tenant", "tenant")]);
  await db.insert(properties).values([
    { id: "h", name: "Grand", propertyType: "hotel", address: "A", region: "Lagos", ownerId: "landlord", managerId: "manager" },
    { id: "own", name: "Own", propertyType: "hotel", address: "A", region: "Lagos", ownerId: "landlord" },
    { id: "flat", name: "Flats", address: "A", region: "Lagos", ownerId: "landlord", managerId: "manager" },
  ]);
  await db.insert(units).values({ id: "f", propertyId: "flat", unitNumber: "1", type: "apartment", rentAmount: "1000" });
  [manager, landlord, tenant, outsider] = await Promise.all(["manager", "landlord", "tenant", "outsider"].map(signIn));
});
afterAll(() => pool.end());

describe("daily figures", () => {
  it("saves a day once, however often it is uploaded", async () => {
    expect((await save(-1).expect(200)).body).toEqual({ saved: true });
    expect((await save(-1).expect(200)).body).toEqual({ saved: true });
    expect(await db.select().from(hotelDays)).toHaveLength(1);
    expect(await db.select().from(hotelCodes)).toHaveLength(5);
    expect(await db.select().from(notifications)).toHaveLength(0);
    const month = await view(manager, day(-1));
    expect(month.total).toMatchObject({ days: 1, revenue: "4000000.50", occupancy: 75, adr: "50000.00", revpar: "37500.00" });
    expect(month.days[0]).toMatchObject({ day: day(-1), sold: 72, arrivals: 20, ledgers: { guest: { closing: "2900000.54" } } });
  });
  it("lets the reports arrive one at a time, and needs new codes explained", async () => {
    await save(-1, { transactions, codes }).expect(400);
    await save(-1, { manager: managerOf() }).expect(200);
    const refused = await save(-1, { transactions }).expect(400);
    expect(refused.body.error).toContain("1000 Transient Room Revenue");
    await save(-1, { transactions, codes: codes.slice(1) }).expect(400);
    expect(await db.select().from(hotelCodes)).toHaveLength(0);
    await save(-1, { transactions, codes }).expect(200);
    await save(-1, { ledgers }).expect(200);
    const [row] = await db.select().from(hotelDays);
    expect(row).toMatchObject({ sold: 72, ledgers, transactions });
    // Known codes can't be changed by an upload, only on purpose.
    await save(-1, { transactions, codes: codes.map((entry) => ({ ...entry, category: "ignore" })) }).expect(200);
    expect((await view(manager, day(-1))).total.food).toBe("400000.50");
    await manager.put("/api/hotels/h/codes").send({ codes: [{ code: "2100", category: "other" }] }).expect(200);
    expect((await view(manager, day(-1))).total).toMatchObject({ food: "0.00", other: "400000.50" });
  });
  it("asks before saving anything odd", async () => {
    const ask = async (n: number, body: object, words: string) => {
      const { body: answer } = await save(n, body).expect(200);
      expect(answer.saved).toBe(false);
      expect(answer.problems.join()).toContain(words);
    };
    await ask(-1, { ...full(), manager: { ...managerOf(), roomRevenue: "3500000" } }, "in the transactions");
    await ask(-1, { ...full(), ledgers: { ...ledgers, guest: { ...ledgers.guest!, closing: "1" } } }, "closing balance");
    await ask(-1, { manager: { ...managerOf(), sold: 98 } }, "than were available");
    expect(await db.select().from(hotelDays)).toHaveLength(0);
    await save(-2).expect(200);
    await ask(-1, full(), "exactly the same as");
    await ask(-1, full(), "the day before closed at");
    await save(-1, { ...full(), confirmed: true }).expect(200, { saved: true });
  });
  it("refuses impossible figures", async () => {
    await save(1).expect(400);
    await save(-1, {}).expect(400);
    await save(-1, { manager: { ...managerOf(), sold: 101 }, confirmed: true }).expect(400);
    await save(-1, { manager: { ...managerOf(), rooms: 0 } }).expect(400);
    await save(-1, { manager: { ...managerOf(), roomRevenue: "1.234" } }).expect(400);
    await save(-1, { ...full(), transactions: [...transactions, transactions[0]] }).expect(400);
    await manager.put("/api/hotels/h/days/2026-02-30").send(full()).expect(400);
  });
  it("finds the gaps, and tells the landlord when a saved day changes", async () => {
    await save(-5, simple("100")).expect(200);
    await save(-2, simple("200")).expect(200);
    expect((await view()).missing).toEqual({ count: 3, first: [day(-4), day(-3), day(-1)] });
    // Without a month, the latest figures are shown, even early in a new month.
    const opened = (await manager.get("/api/hotels/h").expect(200)).body;
    expect(opened.month).toBe(day(-2).slice(0, 7));
    expect(opened.days.at(-1).day).toBe(day(-2));
    await save(-2, simple("300")).expect(200);
    await manager.delete(`/api/hotels/h/days/${day(-5)}`).expect(200);
    await manager.delete(`/api/hotels/h/days/${day(-5)}`).expect(404);
    expect((await db.select().from(notifications)).map((row) => [row.userId, row.title])).toEqual([["landlord", "Hotel figures changed"], ["landlord", "Hotel figures removed"]]);
  });
  it("is the manager's to change, and private to the hotel", async () => {
    await save(-1).expect(200);
    expect((await view(landlord, day(-1))).hotel).toMatchObject({ canEdit: false });
    await save(-1, full(), landlord).expect(403);
    await landlord.delete(`/api/hotels/h/days/${day(-1)}`).expect(403);
    await landlord.put("/api/hotels/h/codes").send({ codes: [] }).expect(403);
    await save(-1, full(), landlord, "own").expect(200);
    for (const path of ["h?month=2027-01", `h/report?from=${day(-5)}&to=${today}`, `h/reported?from=${day(-5)}&to=${today}`]) {
      await outsider.get(`/api/hotels/${path}`).expect(404);
      await tenant.get(`/api/hotels/${path}`).expect(403);
      await request(app).get(`/api/hotels/${path}`).expect(401);
    }
    await save(-1, full(), outsider).expect(404);
    await payout({}, outsider).expect(404);
    await save(-1, full(), manager, "flat").expect(404);
    expect((await outsider.get("/api/hotels").expect(200)).body).toEqual([]);
    expect((await manager.get("/api/hotels").expect(200)).body.map((row: { id: string }) => row.id)).toEqual(["h"]);
    expect((await landlord.get("/api/hotels").expect(200)).body.map((row: { id: string }) => row.id)).toEqual(["h", "own"]);
  });
});

describe("payouts", () => {
  it("charges the fee on what was paid out, and daily figures owe nobody anything", async () => {
    await agree({ hotelFeeFixed: "1000" });
    await save(-1).expect(200);
    expect(await entries()).toEqual([]);
    await payout().expect(200);
    expect(await entries()).toEqual(["income 800000.00 800000.00", "percent_fee 40000.00 -40000.00", "fixed_fee 1000.00 -1000.00"]);
    expect(await owes()).toBe("759000.00");
    const summary = (await manager.get("/api/financial-summary").expect(200)).body;
    expect(JSON.stringify(summary)).toContain("800000");
    const statement = (await landlord.get(`/api/statement?from=${today}&to=${today}`).expect(200)).body;
    expect(statement.totals).toMatchObject({ income: "800000.00", fees: "41000.00" });
  });
  it("follows who collects, and reverses cleanly", async () => {
    await agree({ defaultCollector: "landlord" });
    const { body } = await payout({}, landlord).expect(200);
    expect(await owes()).toBe("-40000.00");
    await outsider.post(`/api/hotels/payouts/${body.payout.id}/reverse`).send({ reason: "Mistake" }).expect(404);
    await manager.post(`/api/hotels/payouts/${body.payout.id}/reverse`).send({ reason: "" }).expect(400);
    const results = await Promise.all([1, 2].map(() => manager.post(`/api/hotels/payouts/${body.payout.id}/reverse`).send({ reason: "Mistake" })));
    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
    expect(await owes()).toBe("0.00");
    expect(await entries()).toHaveLength(4);
    expect((await payout().expect(200)).body.saved).toBe(true);
    expect((await db.select().from(notifications)).filter((row) => row.type === "hotel").map((row) => row.title)).toEqual(["Hotel payout recorded", "Hotel payout reversed", "Hotel payout recorded"]);
  });
  it("asks about overlaps and amounts that don't match the reports", async () => {
    await save(-6, simple("600000")).expect(200);
    await save(-5, simple("500000")).expect(200);
    const mismatch = await payout({ periodFrom: day(-6) }).expect(200);
    expect(mismatch.body.saved).toBe(false);
    expect(mismatch.body.problems[0]).toContain("₦1,100,000");
    expect([nairaText("-1450.50"), nairaText(1450), nairaText("0.00")]).toEqual(["−₦1,450.50", "₦1,450", "₦0"]);
    expect(await db.select().from(hotelPayouts)).toHaveLength(0);
    expect((await payout({ periodFrom: day(-6), revenue: "1100000" }).expect(200)).body.saved).toBe(true);
    expect((await payout().expect(200)).body.problems[0]).toContain("already recorded");
    expect((await payout({ confirmed: true }).expect(200)).body.saved).toBe(true);
    const [first, second] = await Promise.all([payout({ periodFrom: day(-20), periodTo: day(-15) }), payout({ periodFrom: day(-20), periodTo: day(-15) })]);
    expect([first.body.saved, second.body.saved].sort()).toEqual([false, true]);
  });
  it("refuses bad amounts and dates", async () => {
    for (const over of [{ deductions: "1000000" }, { revenue: "0" }, { deductionsNote: "" }, { periodTo: day(1) }, { periodTo: day(-11) }, { paidOn: day(1) }, { periodFrom: day(-400) }]) await payout(over).expect(400);
  });
});

describe("reports and reminders", () => {
  it("adds up months and shows the latest balances", async () => {
    await agree();
    const first = `${addMonths(`${today.slice(0, 7)}-01`, -1)}`;
    await manager.put(`/api/hotels/h/days/${first}`).send(full()).expect(200);
    await manager.put(`/api/hotels/h/days/${addDays(first, 1)}`).send(simple("1000000")).expect(200);
    await payout({ periodFrom: first, periodTo: first, confirmed: true }).expect(200);
    const { body } = await landlord.get(`/api/hotels/h/report?from=${first}&to=${today}`).expect(200);
    expect(body.byMonth).toHaveLength(2);
    expect(body.byMonth[0]).toMatchObject({ month: first.slice(0, 7), days: 2, available: 196, sold: 122, revenue: "5000000.50", occupancy: 62.2, paidOut: "0.00" });
    expect(body.byMonth[1]).toMatchObject({ days: 0, paidOut: "800000.00", fees: "40000.00" });
    expect(body.ledgers.day).toBe(first);
    await manager.get(`/api/hotels/h/report?from=${today}&to=${day(-1)}`).expect(400);
    expect((await manager.get(`/api/hotels/h/reported?from=${first}&to=${addDays(first, 2)}`).expect(200)).body).toEqual({ revenue: "5000000.50", missing: 1 });
  });
  it("reports each gap once, after giving it two days", async () => {
    const run = () => request(app).get("/api/cron/rent-reminders").set("Authorization", "Bearer cron-secret").expect(200);
    const sent = async () => (await db.select().from(notifications)).map((row) => `${row.userId}: ${row.message}`);
    await save(-2, simple("100")).expect(200);
    await run();
    expect(await sent()).toEqual([]);
    await save(-5, simple("200")).expect(200);
    await Promise.all([run(), run()]);
    await run();
    expect(await sent()).toHaveLength(1);
    expect((await sent())[0]).toMatch(/^manager: Grand: no figures for .+ and 1 more day$/);
  });
  it("has a migration that can run twice", async () => {
    const migration = readFileSync("migrations/0010_hotels.sql", "utf8");
    await pool.query(migration);
    await pool.query(migration);
  });
});
