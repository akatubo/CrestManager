// Rent dates and money. Money is handled as whole kobo (BigInt), never floats.

export type RentFrequency = "monthly" | "quarterly" | "biannual" | "annual" | "custom";
export type Instalment = { dueDate: string; periodEnd: string | null; amount: string };

const MONTHS: Record<Exclude<RentFrequency, "custom">, number> = { monthly: 1, quarterly: 3, biannual: 6, annual: 12 };
const DAY_MS = 86_400_000;

export function toKobo(value: string | number): bigint {
  const match = /^(-?)(\d+)(?:\.(\d{1,2})0*)?$/.exec(String(value).trim());
  if (!match) throw new Error(`Not a money amount: ${value}`);
  const kobo = BigInt(match[2]) * BigInt(100) + BigInt((match[3] ?? "").padEnd(2, "0"));
  return match[1] ? -kobo : kobo;
}

export function fromKobo(kobo: bigint): string {
  const abs = kobo < BigInt(0) ? -kobo : kobo;
  const digits = abs.toString().padStart(3, "0");
  return `${kobo < BigInt(0) ? "-" : ""}${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

/** amount × numerator / denominator, rounded half up. For non-negative amounts. */
export function scaleKobo(kobo: bigint, numerator: bigint, denominator: bigint): bigint {
  return (kobo * numerator * BigInt(2) + denominator) / (denominator * BigInt(2));
}

/** percent has at most two decimals, e.g. "7.5". */
export const percentOf = (kobo: bigint, percent: string): bigint => scaleKobo(kobo, toKobo(percent), BigInt(10_000));

/** Calendar date in Nigeria (UTC+1, no daylight saving) as YYYY-MM-DD. */
export const lagosDate = (instant: Date = new Date()): string =>
  new Date(instant.getTime() + 3_600_000).toISOString().slice(0, 10);

const parse = (date: string) => new Date(`${date}T00:00:00Z`);
const format = (date: Date) => date.toISOString().slice(0, 10);
export const addDays = (date: string, days: number) => format(new Date(parse(date).getTime() + days * DAY_MS));
const daysBetween = (from: string, to: string) => Math.round((parse(to).getTime() - parse(from).getTime()) / DAY_MS);

/** Same day n months on, or the month's last day if it is shorter. */
export function addMonths(date: string, months: number): string {
  const start = parse(date);
  const target = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(start.getUTCDate(), lastDay));
  return format(target);
}

/**
 * Rent due at the start of each period, from start to end inclusive. A last
 * period that is cut short is charged by the day.
 */
export function buildSchedule(input: {
  frequency: RentFrequency;
  start: string;
  end: string | null;
  amount: string;
  custom?: { dueDate: string; amount: string }[];
}): Instalment[] {
  const { frequency, start, end } = input;
  if (!end) throw new Error("A rent schedule needs a lease end date");
  if (frequency === "custom") {
    const rows = input.custom ?? [];
    if (!rows.length) throw new Error("Add at least one instalment");
    rows.forEach((row, i) => {
      if (row.dueDate < start || row.dueDate > end) throw new Error("Every instalment must be due within the lease");
      if (i > 0 && row.dueDate <= rows[i - 1].dueDate) throw new Error("Instalment dates must be in order, with no repeats");
    });
    return rows.map((row) => ({ dueDate: row.dueDate, periodEnd: null, amount: fromKobo(toKobo(row.amount)) }));
  }
  const step = MONTHS[frequency];
  const full = toKobo(input.amount);
  const result: Instalment[] = [];
  for (let i = 0; ; i++) {
    const from = addMonths(start, i * step);
    if (from > end) break;
    if (i >= 600) throw new Error("This lease is too long for a rent schedule");
    const next = addMonths(start, (i + 1) * step);
    const cut = addDays(next, -1) > end;
    const amount = cut
      ? scaleKobo(full, BigInt(daysBetween(from, end) + 1), BigInt(daysBetween(from, next)))
      : full;
    if (amount > BigInt(0)) result.push({ dueDate: from, periodEnd: cut ? end : addDays(next, -1), amount: fromKobo(amount) });
  }
  return result;
}

export const frequencyLabel: Record<RentFrequency, string> = {
  monthly: "month", quarterly: "quarter", biannual: "6 months", annual: "year", custom: "lease",
};
