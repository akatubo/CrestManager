import { addDays, fromKobo, toKobo } from "./rent.js";

export const nightsBetween = (checkIn: string, checkOut: string) =>
  Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 86_400_000);

/** 2027-01-03 as "3 Jan 2027", for messages. */
export const dayName = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export const eachNight = (checkIn: string, checkOut: string) =>
  Array.from({ length: Math.max(0, nightsBetween(checkIn, checkOut)) }, (_, i) => addDays(checkIn, i));

/** Friday and Saturday nights. */
export const isWeekend = (night: string) => [5, 6].includes(new Date(`${night}T00:00:00Z`).getUTCDay());

/** Full weeks at the weekly rate when there is one, then night by night. */
export function quote(rates: { nightly: string; weekly?: string | null; weekend?: string | null }, checkIn: string, checkOut: string): string {
  const nights = eachNight(checkIn, checkOut);
  const weeks = rates.weekly ? Math.floor(nights.length / 7) : 0;
  let total = weeks ? toKobo(rates.weekly!) * BigInt(weeks) : BigInt(0);
  for (const night of nights.slice(weeks * 7)) total += toKobo((isWeekend(night) && rates.weekend) || rates.nightly);
  return fromKobo(total);
}

export const SOURCES = { direct: "Direct", airbnb: "Airbnb", booking_com: "Booking.com", other: "Other" } as const;
export const BOOKING_STATUS = { booked: "Booked", checked_in: "Checked in", checked_out: "Checked out", cancelled: "Cancelled", no_show: "No-show" } as const;
