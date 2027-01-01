import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "wouter";
import { Copy } from "lucide-react";
import { FinancePage, QueryState, selectClass, showDate, useFinanceAction } from "@/components/finance/shared";
import { Field, moneyInput } from "@/components/shortlets/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAccess } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import type { CalendarFeed, ShortletSettings } from "@shared/schema";
import { SOURCES } from "@shared/shortlet";

type UnitView = { unit: { id: string; unitNumber: string; rentAmount: string }; property: { id: string; name: string; hasManager: boolean }; settings: ShortletSettings; feeds: CalendarFeed[]; staff: { id: string; name: string }[] };

function Rates({ view }: { view: UnitView }) {
  const { settings, unit, property } = view;
  const [value, setValue] = useState({
    nightlyRate: unit.rentAmount, weekendRate: settings.weekendRate ?? "", weeklyRate: settings.weeklyRate ?? "", cleaningFee: settings.cleaningFee, deposit: settings.deposit,
    minNights: String(settings.minNights), maxGuests: String(settings.maxGuests), checkInTime: settings.checkInTime, checkOutTime: settings.checkOutTime,
    cleaningFeeTo: settings.cleaningFeeTo as string, cleanerId: settings.cleanerId ?? "",
  });
  const save = useFinanceAction({ success: "Prices and rules saved" });
  const bind = (key: keyof typeof value) => ({ id: key, value: value[key], onChange: (event: { target: { value: string } }) => setValue({ ...value, [key]: event.target.value }) });
  return (
    <Card><CardContent className="p-5"><form className="space-y-4" onSubmit={(event) => {
      event.preventDefault();
      save.mutate({ method: "PUT", url: `/api/shortlets/units/${unit.id}/settings`, body: { ...value, minNights: Number(value.minNights), maxGuests: Number(value.maxGuests) } });
    }}>
      <h2 className="font-semibold">Prices and rules</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nightly rate (₦)" required {...moneyInput} min="0.01" {...bind("nightlyRate")} />
        <Field label="Friday and Saturday rate (₦)" {...moneyInput} {...bind("weekendRate")} hint="Leave empty to use the nightly rate." />
        <Field label="Weekly rate (₦)" {...moneyInput} {...bind("weeklyRate")} hint="Used for each full week. Leave empty for no weekly price." />
        <Field label="Cleaning fee (₦)" required {...moneyInput} {...bind("cleaningFee")} />
        {property.hasManager && <Field id="cleaningFeeTo" label="Who pays the cleaner" hint="They keep the cleaning fee. Applies to new bookings."><select className={selectClass} {...bind("cleaningFeeTo")}><option value="manager">Manager</option><option value="landlord">Landlord</option></select></Field>}
        <Field label="Refundable deposit (₦)" required {...moneyInput} {...bind("deposit")} />
        <Field label="Shortest stay (nights)" type="number" min="1" max="365" required inputMode="numeric" {...bind("minNights")} />
        <Field label="Most guests" type="number" min="1" max="50" required inputMode="numeric" {...bind("maxGuests")} />
        <Field label="Check-in from" type="time" required {...bind("checkInTime")} />
        <Field label="Check-out by" type="time" required {...bind("checkOutTime")} />
        <Field id="cleanerId" label="Usual cleaner" hint={view.staff.length ? "Gets a job each time a guest checks out." : "Add staff to this property first."}><select className={selectClass} {...bind("cleanerId")}><option value="">Nobody yet</option>{view.staff.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></Field>
      </div>
      <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save"}</Button>
    </form></CardContent></Card>
  );
}

const WHERE = {
  airbnb: { copy: "In Airbnb, open the listing's calendar, then Availability, then Connect to another website. Copy Airbnb's link and paste it here.", paste: "Paste this link in the same place in Airbnb." },
  booking_com: { copy: "In the Booking.com extranet, open Rates & Availability, then Sync calendars. Copy the export link and paste it here.", paste: "Paste this link in the same place in Booking.com, as an import." },
};

function SiteCalendar({ unitId, source, feed }: { unitId: string; source: "airbnb" | "booking_com"; feed?: CalendarFeed }) {
  const { toast } = useToast();
  const [link, setLink] = useState(feed?.importUrl ?? "");
  const [removing, setRemoving] = useState(false);
  const save = useFinanceAction({ success: "Calendar link saved" });
  const remove = useFinanceAction({ success: "Disconnected", onSuccess: () => { setRemoving(false); setLink(""); } });
  const url = `/api/shortlets/units/${unitId}/feeds`, name = SOURCES[source];
  const ours = feed && `${window.location.origin}/api/calendar/${feed.exportToken}.ics`;
  const copy = () => navigator.clipboard.writeText(ours!).then(() => toast({ title: "Link copied" }), () => toast({ title: "Couldn't copy. Select the link and copy it.", variant: "destructive" }));
  return (
    <div className="space-y-3 border-t p-5 text-sm">
      <div className="flex items-center justify-between gap-3"><h3 className="font-semibold">{name}</h3>
        {!feed ? <Button size="sm" variant="outline" disabled={save.isPending} onClick={() => save.mutate({ url, body: { source, importUrl: null } })}>Connect</Button>
          : <Button size="sm" variant="ghost" aria-expanded={removing} onClick={() => setRemoving(!removing)}>Disconnect</Button>}</div>
      {removing && <div className="rounded-lg bg-slate-50 p-3"><p className="mb-2">Dates stop updating both ways. Bookings already here stay.</p><Button size="sm" variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate({ method: "DELETE", url: `/api/shortlets/feeds/${feed!.id}`, body: undefined })}>Disconnect {name}</Button></div>}
      {feed && <>
        <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); save.mutate({ url, body: { source, importUrl: link } }); }}>
          <Field id={`in-${source}`} label={`1. ${name}'s link`} type="url" value={link} onChange={(event) => setLink(event.target.value)} placeholder="https://" hint={WHERE[source].copy} />
          <Button size="sm" type="submit" disabled={save.isPending || link === (feed.importUrl ?? "")}>{save.isPending ? "Checking…" : "Save link"}</Button>
        </form>
        <Field id={`out-${source}`} label="2. Your CrestManager link" hint={`${WHERE[source].paste} Keep it private: anyone with it can see which dates are taken.`}>
          <div className="flex gap-2"><Input id={`out-${source}`} readOnly value={ours} onFocus={(event) => event.target.select()} /><Button type="button" size="icon" variant="outline" aria-label={`Copy the link for ${name}`} onClick={copy}><Copy className="h-4 w-4" /></Button></div>
        </Field>
        {feed.importUrl && <p className={feed.lastError ? "text-red-800" : "text-slate-600"}>{feed.lastError ? `Not updating: ${feed.lastError}` : feed.lastSyncedAt ? `Last updated ${new Date(feed.lastSyncedAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}` : "Not updated yet"}</p>}
        {feed.conflicts.map((row) => <p key={row.uid} className="text-red-800">Possible double booking: {showDate(row.checkIn)} to {showDate(row.checkOut)} is also booked on {name}.</p>)}
      </>}
    </div>
  );
}

export default function ShortletUnit() {
  const { id } = useParams();
  const query = useQuery<UnitView>({ queryKey: [`/api/shortlets/units/${id}/settings`], staleTime: 0 });
  const view = query.data, canChange = useAccess().can("shortlets");
  return (
    <FinancePage title={view ? `Unit ${view.unit.unitNumber}` : "Shortlet unit"} subtitle={view?.property.name ?? "Shortlets"} current="/shortlets">
      <QueryState query={query}>
        {view && <fieldset disabled={!canChange} className="min-w-0 space-y-5">
          <Rates view={view} />
          <Card>
            <div className="p-5"><h2 className="font-semibold">Airbnb and Booking.com calendars</h2>
              <p className="mt-1 text-sm text-slate-600">Dates booked on one site are closed on the others. The sites check for changes on their own schedule, often every few hours, so a double booking is still possible in between. Prices, guest names and payouts aren't shared.</p></div>
            {(["airbnb", "booking_com"] as const).map((source) => <SiteCalendar key={source} unitId={view.unit.id} source={source} feed={view.feeds.find((row) => row.source === source)} />)}
          </Card>
        </fieldset>}
      </QueryState>
    </FinancePage>
  );
}
