// Reading a hotel's daily reports (made for Opera Cloud's layout) and adding them up.
import { addDays, fromKobo, toKobo } from "./rent.js";

const ZERO = BigInt(0);

export const CATEGORIES = {
  room: "Room revenue", food: "Food and drink", other: "Other revenue", tax: "Tax or service charge",
  cash: "Paid in cash", card: "Paid by card", transfer: "Paid by bank transfer", company: "Billed to a company", other_payment: "Other payment",
  ignore: "Leave out of reports",
} as const;
export type Category = keyof typeof CATEGORIES;
export const PAYMENTS = ["cash", "card", "transfer", "company", "other_payment"] as const satisfies Category[];

export type ManagerFigures = {
  rooms: number; outOfOrder: number; sold: number; roomRevenue: string;
  arrivals: number | null; departures: number | null; stayovers: number | null; noShows: number | null; cancellations: number | null;
};
/** Credits are negative, as in the reports. */
export type Transaction = { code: string; description: string; debit: string; credit: string };
export type Ledger = { opening: string; debits: string; credits: string; closing: string };
export const LEDGERS = { guest: "Guests in the hotel", receivable: "Companies billed", deposit: "Deposits held", package: "Packages" } as const;
export type LedgerName = keyof typeof LEDGERS;
export type Ledgers = Partial<Record<LedgerName, Ledger>>;

export type Report =
  | { kind: "manager"; manager: ManagerFigures; problems: string[] }
  | { kind: "transactions"; transactions: Transaction[]; problems: string[] }
  | { kind: "ledgers"; ledgers: Ledgers; problems: string[] };
export const REPORTS = { manager: "Manager report", transactions: "Daily transactions", ledgers: "Ledger reconciliation" } as const;

/** A file that can't be used. The message is written for the person uploading it. */
export class ReportError extends Error {}

/** ₦1,450 or ₦1,450.50, never ₦1,450.5. */
export const nairaText = (amount: string | number) => {
  const value = Number(amount);
  return `${value < 0 ? "−" : ""}₦${Math.abs(value).toLocaleString("en-NG", { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 })}`;
};
const clean = (text: string | undefined) => (text ?? "").toLowerCase().replace(/[^a-z0-9%]+/g, " ").trim();

/** "12,450.00", "-1,450.00", "(1,450.00)" and "₦1,450" as a plain number. */
export function readNumber(text: string | undefined): number | null {
  let value = (text ?? "").trim().replace(/[\s,₦]|NGN/gi, "").replace(/^[−–]/, "-");
  if (/^\(.+\)$/.test(value)) value = `-${value.slice(1, -1)}`;
  if (!/^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(value)) return null;
  const number = Number(value);
  return Math.abs(number) < 1e12 ? number : null;
}

const count = (text: string | undefined) => { const number = readNumber(text); return number !== null && Number.isInteger(number) && number >= 0 ? number : null; };
/** An empty box in a report means nothing was posted. */
function money(text: string | undefined, where: string): string {
  if (!(text ?? "").trim() || /^[-–—]$/.test(text!.trim())) return "0.00";
  const number = readNumber(text);
  if (number === null) throw new ReportError(`"${text}" isn't an amount (${where})`);
  const fixed = number.toFixed(2);
  return fixed === "-0.00" ? "0.00" : fixed;
}
const add = (values: string[]) => values.reduce((total, value) => total + toKobo(value), ZERO);
const flip = (value: string) => fromKobo(-toKobo(value));
/** Some exports print credits without a minus sign. */
const creditsNegative = <T>(rows: T[], get: (row: T) => string, set: (row: T, value: string) => T): T[] =>
  add(rows.map(get)) > ZERO ? rows.map((row) => set(row, flip(get(row)))) : rows;

function readTransactions(header: string[], rows: string[][]): Report {
  const at = (test: RegExp) => header.findIndex((cell) => test.test(cell));
  const code = at(/\bcode\b/), description = at(/description|name/), debit = at(/debit|revenue/), credit = at(/credit|payment/);
  const lines = new Map<string, Transaction>();
  const problems: string[] = [];
  let stated: { debit: string; credit: string } | undefined;
  for (const row of rows) {
    const name = (row[code] ?? "").trim().replace(/\.0+$/, "");
    const label = (description >= 0 ? row[description] ?? "" : "").trim();
    if (!name && !label && !(row[debit] ?? "").trim() && !(row[credit] ?? "").trim()) continue;
    const amounts = { debit: money(row[debit], label || name), credit: money(row[credit], label || name) };
    if (/^(grand )?total/i.test(name) || (!name && /^(grand )?total/i.test(label))) { stated = amounts; continue; }
    if (!name) throw new ReportError(`"${label}" has no transaction code`);
    const same = lines.get(name);
    lines.set(name, same
      ? { ...same, debit: fromKobo(toKobo(same.debit) + toKobo(amounts.debit)), credit: fromKobo(toKobo(same.credit) + toKobo(amounts.credit)) }
      : { code: name.slice(0, 40), description: (label || name).slice(0, 200), ...amounts });
  }
  if (!lines.size) throw new ReportError("This transactions report has no lines in it");
  const list = Array.from(lines.values());
  if (stated && (toKobo(stated.debit) !== add(list.map((row) => row.debit)) || toKobo(stated.credit) !== add(list.map((row) => row.credit)))) {
    problems.push("The transaction lines don't add up to the total in the report");
  }
  return { kind: "transactions", transactions: creditsNegative(list, (row) => row.credit, (row, value) => ({ ...row, credit: value })), problems };
}

function readLedgers(header: string[], rows: string[][]): Report {
  const at = (test: RegExp) => header.findIndex((cell) => test.test(cell));
  const columns = { opening: at(/opening/), debits: at(/debit/), credits: at(/credit/), closing: at(/closing/) };
  const found: [LedgerName, Ledger][] = [];
  for (const row of rows) {
    const label = clean(row[at(/ledger|name/)]);
    const name = /^guest|in house/.test(label) ? "guest" : /receivable|^ar\b/.test(label) ? "receivable" : /deposit/.test(label) ? "deposit" : /package/.test(label) ? "package" : null;
    if (!name || found.some(([other]) => other === name)) continue;
    found.push([name, {
      opening: money(row[columns.opening], label), debits: money(row[columns.debits], label), credits: money(row[columns.credits], label), closing: money(row[columns.closing], label),
    }]);
  }
  if (!found.length) throw new ReportError("This ledger report has no balances in it");
  const ledgers = creditsNegative(found, ([, row]) => row.credits, ([name, row], value): [LedgerName, Ledger] => [name, { ...row, credits: value }]);
  return { kind: "ledgers", ledgers: Object.fromEntries(ledgers), problems: [] };
}

function readManager(header: string[], rows: string[][], today: number): Report {
  const labels = header.findIndex((cell, i) => i < today && !!cell);
  // "Arrivals / Departures" with "42 / 38" is two figures in one row.
  const figures = rows.flatMap((row) => {
    const names = (row[Math.max(0, labels)] ?? "").split("/"), values = (row[today] ?? "").split("/");
    return names.length > 1 && names.length === values.length ? names.map((name, i) => [clean(name), values[i]]) : [[clean(names.join(" ")), row[today]]];
  });
  const find = (test: RegExp) => figures.find(([name]) => test.test(name))?.[1];
  const rooms = count(find(/^(total )?physical rooms|^total rooms/));
  const sold = count(find(/^(total )?(rooms occupied|occupied rooms|rooms sold)/));
  const revenue = find(/^(total )?room revenue/);
  const missing = [rooms === null && "total physical rooms", sold === null && "rooms occupied", !revenue?.trim() && "room revenue"].filter(Boolean);
  if (missing.length) throw new ReportError(`This manager report doesn't show ${missing.join(", ")}`);
  const manager: ManagerFigures = {
    rooms: rooms!, sold: sold!, roomRevenue: money(revenue, "room revenue"), outOfOrder: count(find(/^(rooms )?(out of order|ooo)/)) ?? 0,
    arrivals: count(find(/^arriv/)), departures: count(find(/^depart/)), stayovers: count(find(/^stay ?overs?/)), noShows: count(find(/^no ?shows?/)), cancellations: count(find(/^cancel/)),
  };
  const problems: string[] = [];
  const measures = measure({ available: manager.rooms - manager.outOfOrder, sold: manager.sold, roomRevenue: toKobo(manager.roomRevenue) });
  const compare = (name: string, text: string | undefined, ours: number, slack: number, percent = false) => {
    let value = readNumber(text?.replace("%", ""));
    if (value !== null && percent && value <= 1 && !text!.includes("%")) value *= 100;
    if (value !== null && Math.abs(value - ours) > slack) problems.push(`The report's ${name} doesn't match its room figures`);
  };
  compare("occupancy", find(/^occupancy/), measures.occupancy, 0.11, true);
  compare("average daily rate", find(/^average daily rate|^adr/), Number(measures.adr), 0.02);
  compare("RevPAR", find(/^revpar|^revenue per available/), Number(measures.revpar), 0.02);
  return { kind: "manager", manager, problems };
}

/** Works out which report a sheet is from its headings. */
export function readReport(sheet: string[][]): Report {
  for (let i = 0; i < Math.min(sheet.length, 20); i++) {
    const header = sheet[i].map(clean), rows = sheet.slice(i + 1);
    const has = (test: RegExp) => header.some((cell) => test.test(cell));
    if (has(/opening/) && has(/closing/) && has(/debit/) && has(/credit/) && has(/ledger|name/)) return readLedgers(header, rows);
    if (has(/\bcode\b/) && has(/debit|revenue/) && has(/credit|payment/)) return readTransactions(header, rows);
    const today = header.findIndex((cell) => /^(today|day|actual today)$/.test(cell));
    if (today > 0 && rows.some((row) => /rooms occupied|occupied rooms|rooms sold/i.test(row.join(" ")))) return readManager(header, rows, today);
  }
  throw new ReportError("This isn't a report CrestManager recognises. It can read the Manager Report, Daily Transactions Summary and Ledger Reconciliation.");
}

/** Comma, semicolon, tab or pipe separated text. */
export function readDelimited(text: string): string[][] {
  const first = text.split(/\r?\n/).slice(0, 10).join("\n");
  const separator = ["\t", ";", "|", ","].map((mark) => [mark, first.split(mark).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [[]];
  let cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (char === '"' && !cell.trim()) { quoted = true; cell = ""; }
    else if (char === separator) { rows[rows.length - 1].push(cell); cell = ""; }
    else if (char === "\n") { rows[rows.length - 1].push(cell.replace(/\r$/, "")); cell = ""; rows.push([]); }
    else cell += char;
  }
  rows[rows.length - 1].push(cell);
  return rows;
}

/** Occupancy and RevPAR leave out rooms that are out of order, as Opera does. */
export function measure({ available, sold, roomRevenue }: { available: number; sold: number; roomRevenue: bigint }) {
  const per = (rooms: number) => (rooms ? Number(roomRevenue) / rooms / 100 : 0).toFixed(2);
  return { occupancy: available ? Math.round((sold / available) * 1000) / 10 : 0, adr: per(sold), revpar: per(available) };
}

export type DayFigures = ManagerFigures & { day: string; transactions: Transaction[] | null; ledgers: Ledgers | null };

/** Things that look wrong but may be right, so the person is asked rather than stopped. */
export function checkDay(figures: DayFigures, categories: Map<string, Category>, before?: Pick<DayFigures, "ledgers"> | null): string[] {
  const { transactions, ledgers } = figures, problems: string[] = [];
  if (figures.sold > figures.rooms - figures.outOfOrder) problems.push("More rooms are occupied than were available");
  if (figures.sold === 0 && toKobo(figures.roomRevenue) > ZERO) problems.push("There is room revenue but no rooms occupied");
  if (transactions) {
    const room = add(transactions.filter((row) => categories.get(row.code) === "room").flatMap((row) => [row.debit, row.credit]));
    if (room !== toKobo(figures.roomRevenue)) problems.push(`Room revenue is ${nairaText(figures.roomRevenue)} in the manager report but ${nairaText(fromKobo(room))} in the transactions`);
  }
  for (const [name, ledger] of Object.entries(ledgers ?? {}) as [LedgerName, Ledger][]) {
    if (toKobo(ledger.opening) + toKobo(ledger.debits) + toKobo(ledger.credits) !== toKobo(ledger.closing)) problems.push(`${LEDGERS[name]}: the closing balance doesn't follow from the day's figures`);
    const last = before?.ledgers?.[name];
    if (last && toKobo(last.closing) !== toKobo(ledger.opening)) problems.push(`${LEDGERS[name]}: opens at ${nairaText(ledger.opening)}, but the day before closed at ${nairaText(last.closing)}`);
  }
  if (transactions && ledgers?.guest && add(transactions.map((row) => row.debit)) !== toKobo(ledgers.guest.debits)) {
    problems.push("The transactions and the guest ledger show different charges for the day");
  }
  return problems;
}

/** Totals for any set of days. Tax is kept apart, so it never counts as revenue. */
export function totalDays(days: DayFigures[], categories: Map<string, Category>) {
  const by = Object.fromEntries(Object.keys(CATEGORIES).map((key) => [key, ZERO])) as Record<Category, bigint>;
  for (const row of days.flatMap((day) => day.transactions ?? [])) {
    const category = categories.get(row.code) ?? "ignore";
    by[category] += toKobo(row.debit) + toKobo(row.credit);
  }
  const roomRevenue = add(days.map((day) => day.roomRevenue));
  const available = days.reduce((total, day) => total + day.rooms - day.outOfOrder, 0);
  const sold = days.reduce((total, day) => total + day.sold, 0);
  return {
    days: days.length, withTransactions: days.filter((day) => day.transactions).length, available, sold, ...measure({ available, sold, roomRevenue }),
    roomRevenue: fromKobo(roomRevenue), food: fromKobo(by.food), other: fromKobo(by.other), revenue: fromKobo(roomRevenue + by.food + by.other), tax: fromKobo(by.tax),
    payments: Object.fromEntries(PAYMENTS.map((key) => [key, fromKobo(-by[key])])) as Record<(typeof PAYMENTS)[number], string>,
  };
}
export type HotelTotals = ReturnType<typeof totalDays>;

/** Every date from one to another, both included. */
export function eachDay(from: string, to: string): string[] {
  const days: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  return days;
}
