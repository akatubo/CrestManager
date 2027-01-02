import { nairaText } from "./hotel.js";
import { addDays, addMonths, frequencyLabel, type Instalment, type RentFrequency } from "./rent.js";
import { unitName } from "./places.js";

export const REMIND_DAYS = [90, 60, 30] as const;
/** How close to the end a lease is listed as ending soon. */
export const SOON_DAYS = REMIND_DAYS[0];

const DAY_MS = 86_400_000;
export const daysUntil = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
export const longDate = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** The day after the current lease ends, for the same length of time. */
export function nextTerm(start: string, end: string): { startDate: string; endDate: string } {
  const startDate = addDays(end, 1);
  for (let months = 1; months <= 600; months++) {
    const last = addDays(addMonths(start, months), -1);
    if (last === end) return { startDate, endDate: addDays(addMonths(startDate, months), -1) };
    if (last > end) break;
  }
  return { startDate, endDate: addDays(startDate, daysUntil(start, end)) };
}

/** "+₦50,000 (10%)", or null when the two can't be compared. */
export function rentChange(before: { amount: string; frequency: RentFrequency }, after: { amount: string; frequency: RentFrequency }): string | null {
  const was = Number(before.amount), now = Number(after.amount);
  if (before.frequency !== after.frequency || !was || !now) return null;
  if (was === now) return "No change";
  const change = now - was;
  return `${change > 0 ? "+" : ""}${nairaText(change.toFixed(2))} (${change > 0 ? "+" : "−"}${Math.abs(Math.round((change / was) * 1000) / 10)}%)`;
}

export type RenewalDocument = { title: string; sections: { heading: string; lines: string[] }[] };

/** The agreement both sides sign. What the form previews is exactly what is stored. */
export function renewalDocument(input: {
  landlord: string; tenant: string; manager: string | null; unit: string; property: string; address: string;
  previousEnd: string; startDate: string; endDate: string;
  rentAmount: string; rentFrequency: RentFrequency; instalments: Pick<Instalment, "dueDate" | "amount">[]; depositAmount: string | null; extraTerms: string;
}): RenewalDocument {
  const rent = input.rentFrequency === "custom" ? `The rent for the whole term is ${nairaText(input.rentAmount)}.` : `The rent is ${nairaText(input.rentAmount)} per ${frequencyLabel[input.rentFrequency]}.`;
  const extra = input.extraTerms.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  return {
    title: "Tenancy renewal agreement",
    sections: [
      { heading: "Who this is between", lines: [`Landlord: ${input.landlord}`, `Tenant: ${input.tenant}`, ...(input.manager ? [`Property manager: ${input.manager}`] : [])] },
      { heading: "The property", lines: [`${unitName(input.unit, true)}, ${input.property}, ${input.address}`] },
      { heading: "The new term", lines: [`The current tenancy ends on ${longDate(input.previousEnd)}. It is renewed from ${longDate(input.startDate)} to ${longDate(input.endDate)}.`] },
      { heading: "Rent", lines: [rent, ...input.instalments.map((row) => `${nairaText(row.amount)} due on ${longDate(row.dueDate)}`)] },
      ...(Number(input.depositAmount) > 0 ? [{ heading: "Deposit", lines: [`The refundable deposit is ${nairaText(input.depositAmount!)}. Anything already paid towards it under the current tenancy counts.`] }] : []),
      ...(extra.length ? [{ heading: "Additional terms", lines: extra }] : []),
      { heading: "Everything else", lines: ["The other terms of the current tenancy stay the same."] },
    ],
  };
}
