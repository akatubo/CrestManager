import { nairaText } from "@shared/hotel";
import { frequencyLabel, lagosDate, type RentFrequency } from "@shared/rent";

const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAY_MS = 86_400_000;

/** ₦1,250,000. A dash where there is no figure, or the person isn't shown it. */
export const money = (amount: string | number | null | undefined) => amount === null || amount === undefined || amount === "" ? "—" : nairaText(amount);

/** "₦2,500,000 per year" */
export const rentText = (amount: string | number | null | undefined, frequency?: RentFrequency | null) =>
  `${money(amount)}${frequency ? (frequency === "custom" ? " in total" : ` per ${frequencyLabel[frequency]}`) : ""}`;

/** A calendar date as YYYY-MM-DD, whether it came as one or as a moment in time. Nigerian time. */
export const dayOf = (value: string | Date) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : lagosDate(new Date(value));

/** 14 Mar 2027 */
export const showDate = (value: string | Date) => {
  const [year, month, day] = dayOf(value).split("-").map(Number);
  return `${day} ${SHORT[month - 1]} ${year}`;
};

/** "2027-03" as March 2027 (or Mar). Anything else, such as an old label, is left alone. */
export const showMonth = (month: string, short = false) => {
  const match = /^(\d{4})-(\d{2})/.exec(month);
  return match ? (short ? SHORT[Number(match[2]) - 1] : `${LONG[Number(match[2]) - 1]} ${match[1]}`) : month;
};
export const thisMonth = () => lagosDate().slice(0, 7);
export const shiftMonth = (month: string, by: number) => {
  const [year, number] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number - 1 + by, 1)).toISOString().slice(0, 7);
};

export const daysSince = (value: string | Date) => Math.round((Date.parse(lagosDate()) - Date.parse(dayOf(value))) / DAY_MS);
/** "today", "1 day", "12 days" */
export const ageText = (value: string | Date) => {
  const days = Math.max(0, daysSince(value));
  return days === 0 ? "today" : days === 1 ? "1 day" : `${days} days`;
};

const nationalNumber = (phone: string) => {
  const digits = phone.replace(/\D/g, "");
  const local = digits.startsWith("234") ? digits.slice(3) : digits.startsWith("0") && !phone.trim().startsWith("+") ? digits.slice(1) : "";
  return local.length === 10 ? local : null;
};
/** +234 803 000 0012. Numbers that aren't Nigerian are shown as they were typed. */
export const showPhone = (phone: string) => {
  const local = nationalNumber(phone);
  return local ? `+234 ${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}` : phone;
};
export const phoneHref = (phone: string) => {
  const local = nationalNumber(phone);
  return `tel:${local ? `+234${local}` : phone.replace(/[^+\d]/g, "")}`;
};

/** "bank_transfer" as Bank transfer */
export const words = (value: string) => {
  const text = value.replaceAll("_", " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
};
export const count = (number: number, one: string, many = `${one}s`) => `${number} ${number === 1 ? one : many}`;

/** 14 Mar 2027, 10:30 */
export const showTime = (value: string | Date) =>
  `${showDate(new Date(value))}, ${new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", hour: "2-digit", minute: "2-digit" }).format(new Date(value))}`;
