import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { BarChart3, ChevronLeft, ChevronRight, Plus, RefreshCw } from "lucide-react";
import { FinancePage, QueryState, naira, selectClass, showDate, useAsk, useFinanceAction } from "@/components/finance/shared";
import { TONE, guestOf, type CalendarData, type CalendarUnit } from "@/components/shortlets/shared";
import { Status, type Question } from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useAccess, useAuth } from "@/hooks/use-auth";
import { showMonth } from "@/lib/format";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { Booking } from "@shared/schema";
import { addDays, addMonths, lagosDate } from "@shared/rent";
import { SOURCES, eachNight } from "@shared/shortlet";
import { unitName } from "@shared/places";

/** Wide enough to tap. */
const CELL = 44;
const weekday = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "narrow", timeZone: "UTC" });

function Month({ data, units, days, today }: { data: CalendarData; units: CalendarUnit[]; days: string[]; today: string }) {
  const canBook = useAccess().can("shortlets");
  const scroller = useRef<HTMLDivElement>(null);
  const todayIndex = days.indexOf(today);
  useEffect(() => { if (scroller.current) scroller.current.scrollLeft = Math.max(0, todayIndex - 1) * CELL; }, [todayIndex, days[0]]);
  const taken = useMemo(() => new Map(data.nights.map((row) => [`${row.unitId} ${row.night}`, row.bookingId])), [data.nights]);
  const bookings = useMemo(() => new Map(data.bookings.map((row) => [row.id, row])), [data.bookings]);
  const columns = { gridTemplateColumns: `5.5rem repeat(${days.length}, ${CELL}px)` };
  const pinned = "sticky left-0 z-10 border-r bg-white";
  return (
    <div ref={scroller} className="overflow-x-auto" tabIndex={0} role="group" aria-label="Calendar">
      <div className="w-max">
        <div className="grid border-b bg-slate-50 text-center text-xs" style={columns}>
          <div className={`${pinned} bg-slate-50`} />
          {days.map((day) => <div key={day} className={`py-2 ${day === today ? "bg-slate-900 font-bold text-white" : "text-slate-600"}`}><span className="block">{day.endsWith("-01") ? new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" }) : weekday(day)}</span>{Number(day.slice(8))}</div>)}
        </div>
        {units.map((unit) => {
          const cells = [];
          for (let i = 0; i < days.length;) {
            const id = taken.get(`${unit.id} ${days[i]}`), booking = id ? bookings.get(id) : undefined;
            if (!booking) {
              cells.push(days[i] < today || !canBook ? <div key={i} className="border-l border-slate-100 bg-slate-50" /> : (
                // The New booking button is the keyboard route to the same form.
                <Link key={i} tabIndex={-1} href={`/shortlets/new?unit=${unit.id}&date=${days[i]}`} aria-label={`Book ${unitName(unit.unitNumber)} from ${showDate(days[i])}`} className="border-l border-slate-100 hover:bg-blue-50" />
              ));
              i++;
              continue;
            }
            let span = 1;
            while (i + span < days.length && taken.get(`${unit.id} ${days[i + span]}`) === id) span++;
            cells.push(
              <Link key={i} href={`/shortlets/bookings/${id}`} style={{ gridColumn: `span ${span}` }} title={`${guestOf(booking)}, ${showDate(booking.checkIn)} to ${showDate(booking.checkOut)}`}
                className={`m-0.5 flex min-w-0 items-center rounded-md px-1.5 text-xs font-medium ${booking.kind === "block" ? "bg-slate-300 text-slate-800" : TONE[booking.status]}`}>
                <span className="truncate">{guestOf(booking)}</span>
              </Link>,
            );
            i += span;
          }
          return (
            <div key={unit.id} className="grid min-h-12 border-b last:border-b-0" style={columns}>
              <Link href={`/shortlets/units/${unit.id}`} className={`${pinned} flex min-w-0 flex-col justify-center px-2 text-sm font-medium underline-offset-2 hover:underline`}>
                <span className="truncate">{unit.unitNumber}</span>
                {!unit.ready && <span className="text-xs font-normal text-amber-800">Not ready</span>}
              </Link>
              {cells}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Approval({ row, unit, landlord }: { row: CalendarData["approvals"][number]; unit?: CalendarUnit; landlord: boolean }) {
  const { ask, dialog } = useAsk();
  const what = row.type === "refund" ? `Refund ${naira(row.amount)}` : `Keep ${naira(row.amount)} of the deposit`;
  const facts = [["Guest", guestOf(row.booking)], ["Unit", unit ? `${unit.propertyName}, ${unitName(unit.unitNumber)}` : "—"], ["Amount", naira(row.amount)], ["Reason given", row.reason ?? "—"]] as Question["facts"];
  const answer = (approve: boolean) => ask(approve ? { title: `${what}?`, body: row.type === "refund" ? "It counts as money returned to the guest." : "It becomes income and doesn't go back to the guest.", confirm: "Approve", facts } : { title: "Reject this request?", confirm: "Reject", danger: true, facts, reason: { label: "Why are you rejecting it?", hint: "Your manager will see this.", optional: true } },
    { url: `/api/shortlets/money/${row.id}/decision`, body: (reason?: string) => ({ approve, reason: reason ?? "" }), said: approve ? "Approved" : "Rejected" });
  return (
    <li className="space-y-3 p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0"><p className="font-medium">{what}</p>
          <p className="text-slate-600">{row.reason}</p>
          <Link href={`/shortlets/bookings/${row.bookingId}`} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4 lg:min-h-0">{guestOf(row.booking)}, {unitName(unit?.unitNumber)}</Link></div>
        {landlord ? (
          <div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => answer(true)}>Approve</Button><Button size="sm" variant="ghost" onClick={() => answer(false)}>Reject</Button></div>
        ) : <Status tone="due">Waiting for the landlord</Status>}
      </div>
      {dialog}
    </li>
  );
}

export default function Shortlets() {
  const { user } = useAuth();
  const { can, sees } = useAccess();
  const canBook = can("shortlets");
  const today = lagosDate();
  const [month, setMonth] = useState(`${today.slice(0, 7)}-01`);
  const [property, setProperty] = useState("");
  const nextMonth = addMonths(month, 1);
  // Two weeks into the next month, so the days ahead show even on the 31st.
  const until = addDays(nextMonth, 14);
  const calendar = useQuery<CalendarData>({ queryKey: [`/api/shortlets/calendar?from=${month}&to=${until}`], staleTime: 0 });
  const act = useFinanceAction({ success: "Saved" });
  const sync = useMutation({
    mutationFn: async (force: boolean) => (await apiRequest("POST", "/api/shortlets/sync", { force })).json() as Promise<{ synced: number; failed: number }>,
    onSuccess: (result) => { if (result.synced || result.failed) queryClient.invalidateQueries({ predicate: (query) => String(query.queryKey[0]).startsWith("/api/shortlets") }); },
  });
  useEffect(() => { sync.mutate(false); }, []);

  const data = calendar.data;
  const days = useMemo(() => eachNight(month, until), [month, until]);
  const unitOf = (id: string) => data?.units.find((unit) => unit.id === id);
  const properties = Array.from(new Map((data?.units ?? []).map((unit) => [unit.propertyId, unit.propertyName])));
  const chosen = properties.some(([id]) => id === property) ? property : properties[0]?.[0];
  const units = (data?.units ?? []).filter((unit) => unit.propertyId === chosen);
  const arriving = data?.today.filter((row) => row.status === "booked") ?? [];
  const leaving = data?.today.filter((row) => row.status === "checked_in" && row.checkOut <= today) ?? [];
  const dirty = data?.units.filter((unit) => !unit.ready) ?? [];
  const problems = data?.feeds.filter((feed) => feed.lastError || feed.conflicts.length) ?? [];

  const stay = (row: Booking, action: "check_in" | "check_out", label: string) => {
    const unit = unitOf(row.unitId);
    return (
      <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
        <Link href={`/shortlets/bookings/${row.id}`} className="min-w-0 hover:underline"><span className="font-medium">{guestOf(row)}</span>
          <span className="block text-slate-600">{unit?.propertyName}, {unitName(unit?.unitNumber)} · {action === "check_in" ? `from ${unit?.settings.checkInTime}` : `by ${unit?.settings.checkOutTime}`}</span>
          {(action === "check_in" ? row.checkIn : row.checkOut) < today && <span className="block text-amber-800">Was due {showDate(action === "check_in" ? row.checkIn : row.checkOut)}</span>}</Link>
        {canBook && <Button size="sm" variant="outline" disabled={act.isPending} aria-label={`${label} ${guestOf(row)}`} onClick={() => act.mutate({ url: `/api/shortlets/bookings/${row.id}/status`, body: { action } })}>{label}</Button>}
      </li>
    );
  };

  return (
    <FinancePage title="Shortlets" subtitle="Bookings, guests and cleaning" current="/shortlets"
      action={canBook && !!units.length && <Button asChild><Link href={`/shortlets/new?unit=${units[0].id}`}><Plus aria-hidden />New booking</Link></Button>}>
      <QueryState query={calendar} empty={!!data && !data.units.length && "No shortlet units yet. Open a property and set how a unit is let to Shortlet."}>
        {data && (
          <div className="space-y-5">
            <div className="flex flex-wrap gap-2 empty:hidden">
              {sees("shortlets") && <Button asChild variant="outline"><Link href="/shortlets/reports"><BarChart3 aria-hidden />Reports</Link></Button>}
              {data.feeds.some((feed) => feed.connected) && <Button variant="outline" disabled={sync.isPending} onClick={() => sync.mutate(true)}><RefreshCw aria-hidden className={`${sync.isPending ? "animate-spin" : ""}`} />{sync.isPending ? "Updating…" : "Update from sites"}</Button>}
            </div>

            {problems.length > 0 && <Card className="border-red-300"><CardContent className="space-y-2 p-4 text-sm" role="alert">
              {problems.map((feed) => {
                const unit = unitOf(feed.unitId);
                return <div key={feed.id}><Link href={`/shortlets/units/${feed.unitId}`} className="font-medium underline">{SOURCES[feed.source]}, {unitName(unit?.unitNumber)}</Link>
                  {feed.lastError && <p>Not updating: {feed.lastError}</p>}
                  {feed.conflicts.map((row) => <p key={row.uid}>Possible double booking: {showDate(row.checkIn)} to {showDate(row.checkOut)} is also booked on {SOURCES[feed.source]}.</p>)}</div>;
              })}
            </CardContent></Card>}

            {data.approvals.length > 0 && <Card><h2 className="border-b px-4 py-3 font-semibold">Waiting for approval</h2><ul className="divide-y">
              {data.approvals.map((row) => <Approval key={row.id} row={row} unit={unitOf(row.booking.unitId)} landlord={user?.role === "landlord"} />)}</ul></Card>}

            <Card><h2 className="border-b px-4 py-3 font-semibold">Today</h2>
              {!arriving.length && !leaving.length && !dirty.length ? <p className="p-4 text-sm text-slate-600">No arrivals, departures or cleaning today.</p> : <ul className="divide-y">
                {leaving.map((row) => stay(row, "check_out", "Check out"))}
                {dirty.map((unit) => <li key={unit.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm"><span><span className="font-medium">Clean {unitName(unit.unitNumber)}</span><span className="block text-slate-600">{unit.propertyName}</span></span>
                  {canBook && <Button size="sm" variant="outline" disabled={act.isPending} onClick={() => act.mutate({ url: `/api/shortlets/units/${unit.id}/ready`, body: {} })}>Mark ready</Button>}</li>)}
                {arriving.map((row) => stay(row, "check_in", "Check in"))}
              </ul>}
            </Card>

            <Card>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b p-3">
                <div className="flex items-center gap-1">
                  <Button variant="outline" size="icon" aria-label="Previous month" onClick={() => setMonth(addMonths(month, -1))}><ChevronLeft className="h-4 w-4" /></Button>
                  <h2 className="min-w-36 text-center font-semibold" aria-live="polite">{showMonth(month)}</h2>
                  <Button variant="outline" size="icon" aria-label="Next month" onClick={() => setMonth(nextMonth)}><ChevronRight className="h-4 w-4" /></Button>
                </div>
                {properties.length > 1 && <select aria-label="Property" className={`${selectClass} sm:w-64`} value={chosen} onChange={(event) => setProperty(event.target.value)}>{properties.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>}
              </div>
              <Month data={data} units={units} days={days} today={today} />
              <p className="border-t px-4 py-3 text-xs text-slate-600">{canBook ? "Tap a free day to book it, a booking to open it, or a unit to set its prices." : "Tap a booking to open it, or a unit to see its prices."}</p>
            </Card>
          </div>
        )}
      </QueryState>
    </FinancePage>
  );
}

