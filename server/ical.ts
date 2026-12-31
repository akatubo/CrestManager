import { addDays } from "../shared/rent.js";

export type FeedSource = "airbnb" | "booking_com";
export type CalendarEvent = { uid: string; checkIn: string; checkOut: string; reservation: boolean; reference: string | null };

const HOSTS: Record<FeedSource, RegExp> = {
  airbnb: /^(www\.)?airbnb\.(com|[a-z]{2}|com?\.[a-z]{2})$/,
  booking_com: /^([a-z0-9-]+\.)*booking\.com$/,
};
const MAX_BYTES = 2_000_000;
const MAX_EVENTS = 1000;

/** The server fetches this address, so it can only be the site it claims to be. */
export function isCalendarUrl(source: FeedSource, value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.port && !url.username && !url.password && HOSTS[source].test(url.hostname);
  } catch {
    return false;
  }
}

export async function fetchCalendar(source: FeedSource, address: string): Promise<string> {
  const signal = AbortSignal.timeout(10_000);
  let url = address;
  for (let hop = 0; hop < 4; hop++) {
    if (!isCalendarUrl(source, url)) throw new Error("The calendar link points to another site");
    const response = await fetch(url, { redirect: "manual", signal, headers: { Accept: "text/calendar", "User-Agent": "CrestManager-Calendar" } });
    const next = response.status >= 300 && response.status < 400 ? response.headers.get("location") : null;
    if (next) { await response.body?.cancel(); url = new URL(next, url).toString(); continue; }
    if (!response.ok || !response.body) throw new Error(response.status === 404 ? "The calendar link no longer works. Copy a new one from the site." : `The site answered with an error (${response.status})`);
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.length;
      if (size > MAX_BYTES) throw new Error("The calendar is too large");
      chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString("utf8");
  }
  throw new Error("The calendar link redirects too many times");
}

const dateOf = (value: string | undefined) => {
  const match = value && /^(\d{4})(\d{2})(\d{2})/.exec(value);
  if (!match) return null;
  const date = `${match[1]}-${match[2]}-${match[3]}`;
  const parsed = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date ? date : null;
};

/** Throws if this isn't a complete calendar, so an error page never looks like "no bookings". */
export function parseCalendar(source: FeedSource, text: string): CalendarEvent[] {
  const lines = text.replace(/\r?\n[ \t]/g, "").split(/\r?\n/).map((line) => line.trimEnd());
  if (!lines.some((line) => line === "BEGIN:VCALENDAR") || !lines.some((line) => line === "END:VCALENDAR")) throw new Error("The link didn't return a calendar");
  const events = new Map<string, CalendarEvent>();
  let current: Record<string, string> | null = null;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") { current = {}; continue; }
    if (line === "END:VEVENT" && current) {
      const checkIn = dateOf(current.DTSTART);
      const checkOut = dateOf(current.DTEND) ?? (checkIn && addDays(checkIn, 1));
      if (current.UID && checkIn && checkOut && checkOut > checkIn && current.STATUS !== "CANCELLED") {
        if (events.size >= MAX_EVENTS) throw new Error("The calendar has too many entries");
        events.set(current.UID, {
          uid: current.UID.slice(0, 500), checkIn, checkOut,
          // Airbnb marks dates the host closed as "not available". Booking.com
          // labels everything, bookings included, as closed.
          reservation: source === "booking_com" || !/not available|blocked/i.test(current.SUMMARY ?? ""),
          reference: /reservations\/details\/([A-Z0-9]{6,20})/.exec(current.DESCRIPTION ?? "")?.[1] ?? null,
        });
      }
      current = null;
      continue;
    }
    if (!current) continue;
    const colon = line.indexOf(":");
    if (colon > 0) current[line.slice(0, colon).split(";")[0].toUpperCase()] = line.slice(colon + 1);
  }
  return Array.from(events.values());
}

const compact = (date: string) => date.replaceAll("-", "");

/** Dates only. Guest details never leave the app. */
export function writeCalendar(rows: { id: string; checkIn: string; checkOut: string }[]): string {
  const stamp = `${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`;
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//CrestManager//Shortlets//EN", "CALSCALE:GREGORIAN",
    ...rows.flatMap((row) => [
      "BEGIN:VEVENT", `UID:${row.id}@crestmanager`, `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${compact(row.checkIn)}`, `DTEND;VALUE=DATE:${compact(row.checkOut)}`, "SUMMARY:Not available", "END:VEVENT",
    ]),
    "END:VCALENDAR", "",
  ].join("\r\n");
}
