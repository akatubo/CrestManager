import { useState, type FormEvent, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation, useParams, useSearch } from "wouter";
import { FinancePage, QueryState, naira, selectClass, showDate, useAsk, useFinanceAction } from "@/components/finance/shared";
import { Field, MethodSelect, TONE, guestOf, moneyInput, type CalendarData } from "@/components/shortlets/shared";
import type { Question } from "@/components/app/ui";
import { phoneHref, showPhone, words } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { useAccess, useAuth } from "@/hooks/use-auth";
import type { Booking, BookingMoney, ShortletSettings } from "@shared/schema";
import { addDays, lagosDate } from "@shared/rent";
import { BOOKING_STATUS, SOURCES, nightsBetween, quote } from "@shared/shortlet";
import { unitName } from "@shared/places";

type Details = Record<"checkIn" | "checkOut" | "guestName" | "guestPhone" | "guestEmail" | "guests" | "source" | "sourceReference" | "accommodation" | "cleaningFee" | "deposit" | "notes", string>;
const fromSite = (source: string) => source === "airbnb" || source === "booking_com";
const nightsLabel = (from: string, to: string) => { const nights = nightsBetween(from, to); return nights > 0 ? `${nights} night${nights === 1 ? "" : "s"}` : "Check-out must be after check-in"; };

/** The fields shared by a new booking and an edited one. */
function BookingFields({ value, set, block = false, lockDates = false, maxGuests, calculated }: { value: Details; set: (changes: Partial<Details>) => void; block?: boolean; lockDates?: boolean; maxGuests: number; calculated?: string }) {
  const site = fromSite(value.source);
  const bind = (key: keyof Details) => ({ id: key, value: value[key], onChange: (event: { target: { value: string } }) => set({ [key]: event.target.value }) });
  return <>
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label={block ? "First night closed" : "Check-in"} type="date" required disabled={lockDates} {...bind("checkIn")} />
      <Field label={block ? "Open again on" : "Check-out"} type="date" required disabled={lockDates} min={value.checkIn ? addDays(value.checkIn, 1) : undefined} {...bind("checkOut")} />
    </div>
    {value.checkIn && value.checkOut && <p className="text-sm text-slate-600">{nightsLabel(value.checkIn, value.checkOut)}</p>}
    {!block && <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Guest name" required maxLength={200} autoComplete="off" {...bind("guestName")} />
        <Field label="Guests" type="number" min="1" max={maxGuests} required inputMode="numeric" {...bind("guests")} />
        <Field label="Phone" type="tel" maxLength={40} autoComplete="off" {...bind("guestPhone")} />
        <Field label="Email" type="email" maxLength={200} autoComplete="off" {...bind("guestEmail")} />
        <Field id="source" label="Booked through"><select className={selectClass} {...bind("source")}>{Object.entries(SOURCES).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></Field>
        <Field label="Booking reference" maxLength={100} {...bind("sourceReference")} />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={site ? "Payout for the stay (₦)" : "Price for the stay (₦)"} required {...moneyInput} {...bind("accommodation")} hint={site ? "What the site pays you after its commission." : undefined} />
        <Field label="Cleaning fee (₦)" required {...moneyInput} {...bind("cleaningFee")} hint={site ? "Use 0 if the payout already includes it." : undefined} />
        <Field label="Refundable deposit (₦)" required {...moneyInput} {...bind("deposit")} />
      </div>
      {calculated && !site && Number(calculated) !== Number(value.accommodation || 0) && <Button type="button" size="sm" variant="outline" onClick={() => set({ accommodation: calculated })}>Use the unit's rates: {naira(calculated)}</Button>}
    </>}
    <Field id="notes" label={block ? "Reason" : "Notes"}><Textarea id="notes" maxLength={2000} value={value.notes} onChange={(event) => set({ notes: event.target.value })} /></Field>
  </>;
}

const body = ({ guests, ...value }: Details) => ({ ...value, guests: Number(guests) });

export function NewBooking() {
  const params = new URLSearchParams(useSearch());
  const [, go] = useLocation();
  const today = lagosDate();
  const units = useQuery<CalendarData>({ queryKey: [`/api/shortlets/calendar?from=${today}&to=${addDays(today, 1)}`], staleTime: 0 });
  const start = /^\d{4}-\d{2}-\d{2}$/.test(params.get("date") ?? "") ? params.get("date")! : today;
  const [unitId, setUnitId] = useState(params.get("unit") ?? "");
  const [block, setBlock] = useState(false);
  const [typed, setTyped] = useState<Partial<Details>>({});
  const save = useFinanceAction({ success: block ? "Dates closed" : "Booking saved", onSuccess: (booking: Booking) => go(block ? "/shortlets" : `/shortlets/bookings/${booking.id}`, { replace: true }) });
  const unit = units.data?.units.find((row) => row.id === unitId) ?? units.data?.units[0];

  // Anything not typed follows the unit's rates and the chosen dates.
  const checkIn = typed.checkIn ?? start;
  const checkOut = typed.checkOut || (checkIn ? addDays(checkIn, unit?.settings.minNights ?? 1) : "");
  const valid = !!checkIn && !!checkOut && checkOut > checkIn && nightsBetween(checkIn, checkOut) <= 730;
  const calculated = unit && valid ? quote({ nightly: unit.rentAmount, weekly: unit.settings.weeklyRate, weekend: unit.settings.weekendRate }, checkIn, checkOut) : "";
  const site = fromSite(typed.source ?? "direct");
  const value: Details = {
    guestName: "", guestPhone: "", guestEmail: "", guests: "1", source: "direct", sourceReference: "", notes: "",
    accommodation: site ? "" : calculated, cleaningFee: site ? "0" : unit?.settings.cleaningFee ?? "0", deposit: site ? "0" : unit?.settings.deposit ?? "0",
    ...typed, checkIn, checkOut,
  };
  const set = (changes: Partial<Details>) => setTyped((old) => ({ ...old, ...changes, ...(changes.checkIn && old.checkOut && old.checkOut <= changes.checkIn ? { checkOut: "" } : {}) }));
  const total = Number(value.accommodation || 0) + Number(value.cleaningFee || 0);
  return (
    <FinancePage title={block ? "Close dates" : "New booking"} subtitle="Shortlets" current="/shortlets">
      <QueryState query={units} empty={!!units.data && !unit && "No shortlet units yet. Open a property and set how a unit is let to Shortlet."}>
        {unit && <Card><CardContent className="p-5"><form className="space-y-4" onSubmit={(event) => {
          event.preventDefault();
          save.mutate({ url: "/api/shortlets/bookings", body: { unitId: unit.id, kind: block ? "block" : "guest", ...(block ? { checkIn, checkOut, notes: value.notes } : body(value)) } });
        }}>
          <div className="flex gap-2" role="group" aria-label="What to add">
            <Button type="button" size="sm" variant={block ? "outline" : "default"} aria-pressed={!block} onClick={() => setBlock(false)}>Guest booking</Button>
            <Button type="button" size="sm" variant={block ? "default" : "outline"} aria-pressed={block} onClick={() => setBlock(true)}>Close dates</Button>
          </div>
          <Field id="unit" label="Unit"><select id="unit" className={selectClass} value={unit.id} onChange={(event) => setUnitId(event.target.value)}>
            {units.data!.units.map((row) => <option key={row.id} value={row.id}>{unitName(row.unitNumber, true)}, {row.propertyName}</option>)}</select></Field>
          <BookingFields value={value} set={set} block={block} maxGuests={unit.settings.maxGuests} calculated={calculated} />
          {!block && <p className="font-semibold">Total {naira(total)}{Number(value.deposit) > 0 && ` plus ${naira(value.deposit)} deposit`}</p>}
          <Button type="submit" disabled={save.isPending || !valid}>{save.isPending ? "Saving…" : block ? "Close these dates" : "Save booking"}</Button>
        </form></CardContent></Card>}
      </QueryState>
    </FinancePage>
  );
}

type Totals = Record<"total" | "paid" | "refunded" | "refundPending" | "due" | "refundable" | "depositHeld" | "depositFree" | "depositDue" | "keepPending" | "paymentChecking" | "depositChecking", string>;
/** What is left to record, once entries still being checked are counted. */
const left = (due: string, checking: string) => String(Math.max(0, Math.round((Number(due) - Number(checking)) * 100) / 100));
const stayLeft = ({ totals }: BookingView) => left(totals.due, totals.paymentChecking), depositLeft = ({ totals }: BookingView) => left(totals.depositDue, totals.depositChecking);
type BookingView = { booking: Booking; money: BookingMoney[]; totals: Totals; settings: ShortletSettings; unit: { id: string; unitNumber: string; rentAmount: string }; property: { id: string; name: string; hasManager: boolean } };
const MONEY: Record<BookingMoney["type"], string> = { payment: "Payment", refund: "Refund", deposit: "Deposit received", deposit_return: "Deposit returned", deposit_keep: "Deposit kept" };
const STATUS: Record<BookingMoney["status"], string> = { completed: "", checking: "Waiting to be checked", pending: "Waiting for the landlord", rejected: "Rejected", reversed: "Reversed" };

/** Payment, refund and deposit forms share the date, method and reference. */
function MoneyForm({ id, guest, submit, question, build, children, done }: { id: string; guest: string; submit: string; question: Question; build: () => Record<string, unknown>; children: ReactNode; done: () => void }) {
  const [method, setMethod] = useState("bank_transfer");
  const [reference, setReference] = useState("");
  const [paidOn, setPaidOn] = useState(lagosDate());
  const { ask, dialog } = useAsk(done);
  return (
    <form className="grid gap-3 border-t p-4 sm:grid-cols-2" onSubmit={(event: FormEvent) => { event.preventDefault(); ask({ ...question, facts: [["Guest", guest], ...question.facts ?? [], ["Date", showDate(paidOn)], ["Method", words(method)], !!reference && ["Reference", reference]] }, { url: `/api/shortlets/bookings/${id}/money`, body: { method, reference, paidOn, ...build() } }); }}>
      {children}
      <Field id="money-date" label="Date" type="date" required max={lagosDate()} value={paidOn} onChange={(event) => setPaidOn(event.target.value)} />
      <Field id="money-method" label="Method"><MethodSelect id="money-method" value={method} onChange={setMethod} /></Field>
      <Field id="money-reference" label="Reference" maxLength={200} value={reference} onChange={(event) => setReference(event.target.value)} />
      <div className="flex items-end"><Button type="submit" className="w-full sm:w-auto">{submit}</Button></div>{dialog}
    </form>
  );
}

function PaymentForm({ view, done }: { view: BookingView; done: () => void }) {
  const [stay, setStay] = useState(stayLeft(view)), [deposit, setDeposit] = useState(depositLeft(view));
  return <MoneyForm id={view.booking.id} guest={guestOf(view.booking)} question={{ title: "Record this payment?", confirm: `Record ${naira(Number(stay || 0) + Number(deposit || 0))}`, facts: [Number(stay) > 0 && ["Stay and cleaning", naira(stay)], Number(deposit) > 0 && ["Deposit", naira(deposit)]] }} submit="Save payment" done={done} build={() => ({ type: "payment", stay: stay || "0", deposit: deposit || "0" })}>
    {Number(stayLeft(view)) > 0 && <Field id="pay-stay" label="For the stay and cleaning (₦)" {...moneyInput} max={stayLeft(view)} value={stay} onChange={(event) => setStay(event.target.value)} />}
    {Number(depositLeft(view)) > 0 && <Field id="pay-deposit" label="For the deposit (₦)" {...moneyInput} max={depositLeft(view)} value={deposit} onChange={(event) => setDeposit(event.target.value)} />}
  </MoneyForm>;
}

function RefundForm({ view, done, landlord }: { view: BookingView; done: () => void; landlord: boolean }) {
  const [amount, setAmount] = useState(""), [reason, setReason] = useState("");
  return <MoneyForm id={view.booking.id} guest={guestOf(view.booking)} question={{ title: landlord ? "Record this refund?" : "Ask the landlord to refund this?", body: landlord ? "It counts as money returned to the guest." : "It counts once the landlord approves.", confirm: landlord ? `Refund ${naira(amount || "0")}` : "Ask the landlord", facts: [["Refund", naira(amount || "0")], ["Reason", reason]] }} submit={landlord ? "Record refund" : "Ask the landlord"} done={done} build={() => ({ type: "refund", amount, reason })}>
    <Field id="refund-amount" label="Refund (₦)" required {...moneyInput} max={view.totals.refundable} value={amount} onChange={(event) => setAmount(event.target.value)} hint={`Up to ${naira(view.totals.refundable)}`} />
    <Field id="refund-reason" label="Reason" required minLength={3} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} />
  </MoneyForm>;
}

function DepositForm({ view, done, landlord }: { view: BookingView; done: () => void; landlord: boolean }) {
  const [keep, setKeep] = useState("0"), [reason, setReason] = useState("");
  const keeping = Number(keep) > 0;
  return <MoneyForm id={view.booking.id} guest={guestOf(view.booking)} question={{ title: keeping ? "Keep part of the deposit?" : "Return the whole deposit?", body: keeping && !landlord ? "The landlord has to approve what is kept." : undefined, confirm: keeping ? `Keep ${naira(keep)}` : `Return ${naira(view.totals.depositFree)}`, facts: [["Goes back to the guest", naira(Math.max(0, Number(view.totals.depositFree) - Number(keep || 0)))], keeping && ["Kept", naira(keep)], keeping && ["Reason", reason]] }} submit={keeping && !landlord ? "Return the rest and ask the landlord" : "Save"} done={done} build={() => ({ type: "settle_deposit", keep: keep || "0", reason })}>
    <Field id="keep" label="Amount to keep (₦)" {...moneyInput} max={view.totals.depositFree} value={keep} onChange={(event) => setKeep(event.target.value)} hint={`${naira(Math.max(0, Number(view.totals.depositFree) - Number(keep || 0)))} goes back to the guest`} />
    {keeping && <Field id="keep-reason" label="Why it is being kept" required minLength={3} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} />}
  </MoneyForm>;
}

function EditForm({ view, done }: { view: BookingView; done: () => void }) {
  const { booking } = view;
  const [value, setValue] = useState<Details>({
    checkIn: booking.checkIn, checkOut: booking.checkOut, guestName: booking.guestName ?? "", guestPhone: booking.guestPhone ?? "", guestEmail: booking.guestEmail ?? "",
    guests: String(booking.guests), source: booking.source, sourceReference: booking.sourceReference ?? "", accommodation: booking.accommodation, cleaningFee: booking.cleaningFee, deposit: booking.deposit, notes: booking.notes ?? "",
  });
  const save = useFinanceAction({ success: "Booking updated", onSuccess: done });
  const block = booking.kind === "block";
  const calculated = value.checkOut > value.checkIn ? quote({ nightly: view.unit.rentAmount, weekly: view.settings.weeklyRate, weekend: view.settings.weekendRate }, value.checkIn, value.checkOut) : "";
  return <form className="space-y-4 border-t p-4" onSubmit={(event) => {
    event.preventDefault();
    save.mutate({ method: "PATCH", url: `/api/shortlets/bookings/${booking.id}`, body: block ? { checkIn: value.checkIn, checkOut: value.checkOut, notes: value.notes } : body(value) });
  }}>
    {booking.feedId && <p className="text-sm text-slate-600">The dates come from {SOURCES[booking.source]}, so change them there.</p>}
    <BookingFields value={value} set={(changes) => setValue({ ...value, ...changes })} block={block} lockDates={!!booking.feedId || booking.status === "checked_out"} maxGuests={view.settings.maxGuests} calculated={calculated} />
    <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save changes"}</Button>
  </form>;
}

/** Ending a stay early, cancelling it, or recording that nobody came. */
function endQuestion(view: BookingView, action: "cancel" | "no_show" | "check_out"): Question {
  const { booking, totals, property, unit } = view, block = booking.kind === "block";
  const facts: Question["facts"] = [["Guest", guestOf(booking)], ["Unit", `${property.name}, ${unitName(unit.unitNumber)}`], ["Dates", `${showDate(booking.checkIn)} to ${showDate(booking.checkOut)}`]];
  if (action === "check_out") return { title: "Check out early?", body: `The guest is due to leave on ${showDate(booking.checkOut)}. The nights that are left become free. The price doesn't change.`, confirm: "Check out now", facts };
  return {
    title: block ? "Open these dates?" : action === "cancel" ? "Cancel this booking?" : "Record that the guest didn't arrive?", facts: block ? facts.slice(1) : facts, danger: !block,
    body: `The dates become free again.${Number(totals.refundable) > 0 ? " Money already paid stays recorded. Add a refund if any is going back." : ""}${booking.feedId ? ` Cancel it on ${SOURCES[booking.source]} too.` : ""}`,
    confirm: block ? "Open dates" : action === "cancel" ? "Cancel booking" : "Record no-show", reason: { label: "Reason", optional: true },
  };
}

function MoneyRow({ row, landlord, mine }: { row: BookingMoney; landlord: boolean; mine: boolean }) {
  const { can, confirms } = useAccess();
  const { ask, dialog } = useAsk();
  const facts: Question["facts"] = [["Entry", MONEY[row.type]], ["Amount", naira(row.amount)], ["Date", showDate(row.paidOn)], !!row.reason && ["Reason given", row.reason]];
  const decide = (approve: boolean, withdraw = false) => ask(approve ? { title: `Approve ${naira(row.amount)}?`, confirm: "Approve", facts } : withdraw ? { title: "Withdraw this entry?", body: "It stops waiting and doesn't count.", confirm: "Withdraw", danger: true, facts } : { title: "Reject this request?", confirm: "Reject", danger: true, facts },
    { url: `/api/shortlets/money/${row.id}/decision`, body: { approve }, said: approve ? "Approved" : withdraw ? "Withdrawn" : "Rejected" });
  const reverse = () => ask({ title: "Reverse this entry?", body: "This can't be undone. It stays on record but no longer counts.", confirm: `Reverse ${naira(row.amount)}`, danger: true, facts, reason: { label: "What went wrong?" } }, { url: `/api/shortlets/money/${row.id}/reverse`, body: (reason?: string) => ({ reason }), said: "Entry reversed" });
  const out = row.type === "refund" || row.type === "deposit_return";
  const reversible = row.status === "completed" && confirms(row.amount) && (landlord || (row.type !== "refund" && row.type !== "deposit_keep"));
  return <li className="space-y-3 p-4 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="min-w-0"><p className="font-medium">{MONEY[row.type]}</p><p className="text-slate-600">{showDate(row.paidOn)}{row.reference && ` · ${row.reference}`}{row.heldBy && !out && ` · held by the ${row.heldBy}`}</p>{row.reason && <p>{row.reason}</p>}
        {STATUS[row.status] && <p className="text-amber-800">{STATUS[row.status]}{row.decisionReason && `: ${row.decisionReason}`}</p>}</div>
      <p className={`font-semibold ${row.status === "reversed" || row.status === "rejected" ? "text-slate-500 line-through" : ""}`}>{naira(out ? -Number(row.amount) : row.amount)}</p>
    </div>
    <div className="flex flex-wrap gap-2 empty:hidden">
      {row.status === "pending" && landlord && <><Button size="sm" variant="outline" onClick={() => decide(true)}>Approve</Button><Button size="sm" variant="ghost" onClick={() => decide(false)}>Reject</Button></>}
      {row.status === "checking" && confirms(row.amount) && can("confirm_money") && <Button asChild size="sm"><Link href="/checks">Check it</Link></Button>}
      {(row.status === "pending" || row.status === "checking") && !landlord && mine && <Button size="sm" variant="outline" onClick={() => decide(false, true)}>Withdraw</Button>}
      {reversible && <Button size="sm" variant="ghost" aria-label={`Reverse ${MONEY[row.type].toLowerCase()} of ${naira(row.amount)}`} onClick={reverse}>Reverse</Button>}
    </div>
    {dialog}
  </li>;
}

type Panel = "edit" | "payment" | "refund" | "deposit" | null;

export function BookingPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const landlord = user?.role === "landlord";
  const { team, can, confirms } = useAccess();
  const query = useQuery<BookingView>({ queryKey: ["/api/shortlets/bookings", id], staleTime: 0 });
  const [panel, setPanel] = useState<Panel>(null);
  const act = useFinanceAction({ success: "Saved" }), end = useAsk();
  const view = query.data, done = () => setPanel(null);
  const toggle = (name: Panel, label: string, variant: "default" | "outline" = "outline") => <Button variant={variant} aria-expanded={panel === name} onClick={() => setPanel(panel === name ? null : name)}>{label}</Button>;
  const finish = (action: "cancel" | "no_show" | "check_out", label: string, variant: "default" | "outline" = "outline") => <Button variant={variant} onClick={() => end.ask(endQuestion(view!, action), { url: `/api/shortlets/bookings/${id}/status`, body: (reason?: string) => ({ action, reason: reason ?? "" }) })}>{label}</Button>;
  const today = lagosDate();
  if (!view) return <FinancePage title="Booking" subtitle="Shortlets" current="/shortlets"><QueryState query={query}>{null}</QueryState></FinancePage>;
  const { booking, totals, unit, property, settings, money } = view;
  const block = booking.kind === "block", open = booking.status === "booked" || booking.status === "checked_in";
  const canPay = Number(stayLeft(view)) > 0 || Number(depositLeft(view)) > 0, checking = Number(totals.paymentChecking) + Number(totals.depositChecking);
  return (
    <FinancePage title={block ? "Closed dates" : "Booking"} subtitle="Shortlets" current="/shortlets">
      <div className="space-y-5">
        <Card>
          <CardContent className="space-y-4 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0"><h2 className="break-words text-xl font-semibold">{guestOf(booking)}</h2><p className="text-sm text-slate-600">{property.name}, <Link href={`/shortlets/units/${unit.id}`} className="underline">{unitName(unit.unitNumber)}</Link></p></div>
              <Badge className={`${TONE[booking.status]} hover:${TONE[booking.status]}`}>{block && booking.status === "booked" ? "Closed" : block ? "Open again" : BOOKING_STATUS[booking.status]}</Badge>
            </div>
            <dl className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-4 text-sm sm:grid-cols-[repeat(4,minmax(0,1fr))]">
              <div><dt className="text-slate-600">{block ? "From" : "Check-in"}</dt><dd className="font-medium">{showDate(booking.checkIn)}{!block && `, ${settings.checkInTime}`}</dd></div>
              <div><dt className="text-slate-600">{block ? "Open again on" : "Check-out"}</dt><dd className="font-medium">{showDate(booking.checkOut)}{!block && `, ${settings.checkOutTime}`}</dd></div>
              <div><dt className="text-slate-600">Length</dt><dd className="font-medium">{nightsLabel(booking.checkIn, booking.checkOut)}</dd></div>
              {!block && <><div><dt className="text-slate-600">Guests</dt><dd className="font-medium">{booking.guests}</dd></div>
                <div><dt className="text-slate-600">Booked through</dt><dd className="break-words font-medium">{SOURCES[booking.source]}{booking.sourceReference && ` (${booking.sourceReference})`}</dd></div>
                {booking.guestPhone && <div><dt className="text-slate-600">Phone</dt><dd><a className="break-words font-medium underline" href={phoneHref(booking.guestPhone)}>{showPhone(booking.guestPhone)}</a></dd></div>}
                {booking.guestEmail && <div className="col-span-2"><dt className="text-slate-600">Email</dt><dd><a className="break-words font-medium underline" href={`mailto:${booking.guestEmail}`}>{booking.guestEmail}</a></dd></div>}</>}
            </dl>
            {booking.notes && <p className="whitespace-pre-wrap break-words text-sm">{booking.notes}</p>}
            {booking.cancelReason && <p className="text-sm text-slate-600">{booking.cancelReason}</p>}
            {can("shortlets") && (open || booking.status === "checked_out") && <div className="flex flex-wrap gap-2">
              {!block && booking.status === "booked" && booking.checkIn <= today && <Button disabled={act.isPending} onClick={() => act.mutate({ url: `/api/shortlets/bookings/${id}/status`, body: { action: "check_in" } })}>Check in</Button>}
              {booking.status === "checked_in" && (booking.checkOut > today ? finish("check_out", "Check out", "default") : <Button disabled={act.isPending} onClick={() => act.mutate({ url: `/api/shortlets/bookings/${id}/status`, body: { action: "check_out" } })}>Check out</Button>)}
              {!(block && booking.feedId) && toggle("edit", "Edit")}
              {booking.status === "booked" && finish("cancel", block ? "Open these dates" : "Cancel booking")}
              {!block && booking.status === "booked" && booking.checkIn <= today && finish("no_show", "Guest didn't arrive")}
            </div>}
          </CardContent>
          {panel === "edit" && <EditForm key={String(booking.updatedAt)} view={view} done={done} />}
          {end.dialog}
        </Card>

        {!block && <Card>
          <CardContent className="space-y-4 p-5">
            <h2 className="font-semibold">Money</h2>
            <dl className="space-y-1 text-sm">
              {([[fromSite(booking.source) ? "Payout for the stay" : "Price for the stay", booking.accommodation], ["Cleaning fee", booking.cleaningFee], ["Paid", totals.paid], ...(Number(totals.refunded) > 0 ? [["Refunded", totals.refunded]] : [])] as [string, string][]).map(([label, amount]) => <div key={label} className="flex justify-between gap-3"><dt className="text-slate-600">{label}</dt><dd>{naira(amount)}</dd></div>)}
              <div className="flex justify-between gap-3 border-t pt-2 text-base font-semibold"><dt>Left to pay</dt><dd>{naira(totals.due)}</dd></div>
              <div className="flex justify-between gap-3 pt-2"><dt className="text-slate-600">Deposit held for the guest</dt><dd>{naira(totals.depositHeld)}{Number(totals.depositDue) > 0 && ` (${naira(totals.depositDue)} to collect)`}</dd></div>
            </dl>
            {checking > 0 && <p className="text-sm text-amber-800">{naira(checking)} more has been entered and is waiting to be checked.</p>}
            {property.hasManager && money.some((row) => row.type === "payment" && !row.heldBy) && <p className="text-sm text-amber-800">No {team ? "management terms" : <Link href="/agreements" className="underline">management terms</Link>} are agreed for this property, so this money isn't counted in who owes whom.</p>}
            {can("record_money") && <div className="flex flex-wrap gap-2 empty:hidden">
              {canPay && toggle("payment", "Record payment", "default")}
              {Number(totals.refundable) > 0 && toggle("refund", "Refund")}
              {Number(totals.depositFree) > 0 && toggle("deposit", "Return deposit")}
            </div>}
          </CardContent>
          {panel === "payment" && <PaymentForm view={view} done={done} />}
          {panel === "refund" && <RefundForm view={view} done={done} landlord={landlord} />}
          {panel === "deposit" && <DepositForm view={view} done={done} landlord={landlord} />}
          {money.length > 0 && <ul className="divide-y border-t">{money.map((row) => <MoneyRow key={row.id} row={row} landlord={landlord} mine={team ? row.enteredBy === user?.id || confirms(row.amount) : row.recordedBy === user?.id} />)}</ul>}
        </Card>}
      </div>
    </FinancePage>
  );
}
