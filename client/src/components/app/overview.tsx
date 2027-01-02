import { useId, type ReactNode } from "react";
import { useQueries } from "@tanstack/react-query";
import { Link } from "wouter";
import { ChevronLeft, ChevronRight, Wrench, type LucideIcon } from "lucide-react";
import { RowsLoading, TextLink } from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { count, money, shiftMonth, showMonth, thisMonth } from "@/lib/format";
import { isOpenRepair, rentState, type HeldUnit, type RentRow, type Repair } from "@/lib/records";
import { cn } from "@/lib/utils";
import { areaOf, shortUnit, unitName } from "@shared/places";
import type { Property } from "@shared/schema";

/** The pieces of the manager's and landlord's Overview. Open on the page, divided by lines. */

export function Block({ title, note, children, className }: { title: string; note?: ReactNode; children: ReactNode; className?: string }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cn("min-w-0", className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 border-b pb-2"><h2 id={id} className="text-xl">{title}</h2>{note && <p className="text-sm text-muted-foreground">{note}</p>}</div>
      {children}
    </section>
  );
}

// ------------------------------------------------------------
// Money
// ------------------------------------------------------------

/** The one figure the page is about. `amount` is missing while it loads. */
export const Figure = ({ label, amount, bad, children }: { label: string; amount?: number | string; bad?: boolean; children: ReactNode }) => (
  <div>
    <h2 className={cn("text-base font-semibold tracking-normal", bad ? "text-red-700" : "text-muted-foreground")}>{label}</h2>
    {amount === undefined ? <div role="status" aria-label="Loading"><Skeleton className="my-1.5 h-11 w-56" /><Skeleton className="h-5 w-64 max-w-full" /></div> : <>
      <p className="break-words text-[clamp(2.25rem,11vw,2.75rem)] font-bold leading-[1.1] tracking-[-0.03em] tabular-nums xl:text-[54px]">{money(amount)}</p>
      <div className="mt-1.5 text-muted-foreground">{children}</div></>}
  </div>
);

/** How much of a month's rent is in, and the way to other months. */
export function MonthRent({ month, onMonth, rows, children }: { month: string; onMonth: (month: string) => void; rows: RentRow[]; children?: ReactNode }) {
  const sum = (of: (row: RentRow) => string) => rows.reduce((all, row) => all + Number(of(row)), 0);
  const live = rows.filter((row) => row.period === month && row.status !== "cancelled");
  const due = live.reduce((all, row) => all + Number(row.amount), 0), left = live.reduce((all, row) => all + Number(row.remaining), 0);
  const before = sum((row) => (row.period < month ? row.remaining : "0")), rate = due ? Math.round(((due - left) / due) * 100) : 0;
  const step = (by: number, Icon: LucideIcon, off?: boolean) => <Button size="icon" variant="ghost" className="lg:h-9 lg:w-9" aria-label={`Show ${showMonth(shiftMonth(month, by))}`} disabled={off} onClick={() => onMonth(shiftMonth(month, by))}><Icon aria-hidden /></Button>;
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <div className="-ml-3 flex min-w-0 items-center lg:-ml-2.5">{step(-1, ChevronLeft)}<h3 className="text-base" aria-live="polite">{month.slice(0, 4) === thisMonth().slice(0, 4) ? showMonth(month).split(" ")[0] : showMonth(month)} rent</h3>{step(1, ChevronRight, month >= shiftMonth(thisMonth(), 12))}</div>
        {due > 0 && <span className="shrink-0 text-muted-foreground tabular-nums">{rate}% collected</span>}
      </div>
      {due > 0 ? <>
        <div role="img" aria-label={`${rate}% collected`} className="mb-2 mt-1 h-3 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-primary" style={{ width: `${rate}%` }} /></div>
        <p className="text-[15px] tabular-nums text-muted-foreground">{money(due - left)} paid of {money(due)} due{left > 0 && `. ${money(left)} still to pay.`}</p>
      </> : <p className="text-[15px] text-muted-foreground">No rent falls due this month.</p>}
      {before > 0 && <p className="text-[15px] tabular-nums text-muted-foreground">{money(before)} unpaid from earlier months.</p>}
      {children}
    </div>
  );
}

/** Two or three smaller amounts side by side. */
export const Amounts = ({ items }: { items: [string, string][] }) => (
  <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-3 border-t pt-3">{items.map(([label, value]) => <div key={label}><dt className="text-sm text-muted-foreground">{label}</dt><dd className="text-lg font-bold tabular-nums tracking-tight">{value}</dd></div>)}</dl>
);

// ------------------------------------------------------------
// Plain facts
// ------------------------------------------------------------

export type Fact = { icon: LucideIcon; number: number | undefined; one: string; many: string; note: string; href: string };
/** Counts that lead to their lists. Three across on a phone. */
export const FactStrip = ({ items }: { items: Fact[] }) => items.length > 0 && (
  <ul aria-label="At a glance" className="grid auto-cols-fr grid-flow-col gap-x-2 border-y sm:gap-x-7">
    {items.map(({ icon: Icon, number, one, many, note, href }) => (
      <li key={many} className="min-w-0"><Link href={href} className="group flex h-full items-start gap-3 py-3 sm:items-center">
        <Icon className="hidden h-[22px] w-[22px] shrink-0 text-primary sm:block" aria-hidden />
        <span className="min-w-0"><span className="block font-semibold leading-tight underline-offset-4 group-hover:underline"><span className="block text-[22px] font-bold tabular-nums sm:inline sm:text-base sm:font-semibold">{number ?? "—"}</span>{" "}<span className="text-sm font-normal text-muted-foreground sm:text-base sm:font-semibold sm:text-foreground">{number === 1 ? one : many}</span></span>
          <span className="mt-0.5 block text-sm leading-tight text-muted-foreground">{number === undefined ? "Not loaded" : note}</span></span>
      </Link></li>))}
  </ul>
);

// ------------------------------------------------------------
// To do
// ------------------------------------------------------------

/** How many of each kind are listed before "See all". */
export const SHOWN = 3;
export type Task = { key: string; icon: LucideIcon; urgent?: boolean; title: string; detail: string; /** What the button does, in full, for screen readers. */ about: string; label: string; /** For narrow spaces. */ short?: string; go: string | (() => void) };
export type Kind = { tasks: Task[]; all: string; href: string };

export function Tasks({ kinds }: { kinds: Kind[] }) {
  return (
    <ul className="divide-y">{kinds.flatMap(({ tasks, all, href }) => [
      ...tasks.slice(0, SHOWN).map(({ key, icon: Icon, urgent, title, detail, about, label, short = label, go }) => {
        const words = <><span className="sm:hidden lg:inline xl:hidden">{short}</span><span className="hidden sm:inline lg:hidden xl:inline">{label}</span></>;
        const look = "w-[88px] shrink-0 border-slate-300 px-2 font-semibold text-primary sm:w-[148px] lg:h-10 lg:w-[88px] xl:w-[148px]";
        return <li key={key} className="flex items-center gap-3.5 py-3">
          <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-[10px]", urgent ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-700")}><Icon className="h-5 w-5" aria-hidden /></span>
          <div className="min-w-0 flex-1"><p className="break-words font-semibold leading-snug">{title}</p><p className="break-words text-sm leading-snug text-muted-foreground">{detail}</p></div>
          {typeof go === "string" ? <Button asChild variant="outline" className={look}><Link href={go} aria-label={about}>{words}</Link></Button> : <Button variant="outline" className={look} aria-label={about} onClick={go}>{words}</Button>}
        </li>;
      }),
      ...(tasks.length > SHOWN ? [<li key={all} className="py-1 pl-[54px]"><TextLink href={href}>See all {tasks.length} {all}</TextLink></li>] : []),
    ])}</ul>
  );
}

// ------------------------------------------------------------
// Units
// ------------------------------------------------------------

/** More than this and only the properties with something going on are fetched. */
export const MAX_BOARDS = 12;
const BOARDS_SHOWN = 6, TILES = 24;
export type Look = "overdue" | "held" | "empty" | "ending" | "let";
export type Board = { property: Property; units: (HeldUnit & { look: Look; repair: boolean })[]; loading: boolean; failed: boolean };

const LOOKS: Record<Look, { label: string; className: string }> = {
  let: { label: "Let", className: "border-brand-200/60 bg-[#D3E4EA] text-brand-900" },
  overdue: { label: "Rent overdue", className: "border-red-700 bg-red-700 text-white" },
  ending: { label: "Lease ending", className: "border-amber-200 bg-amber-200 text-amber-950" },
  held: { label: "Held for an applicant", className: "border-slate-400 bg-card text-slate-600" },
  empty: { label: "Empty", className: "border-dashed border-slate-400 bg-card text-slate-600" },
};

/** Every unit on a lease and how it stands. Shortlets and hotels fill by the night, so they have their own pages. */
export function useBoards({ properties, rent, repairs, ending, enabled = true }: { properties: Property[]; rent?: RentRow[]; repairs?: Repair[]; ending: { propertyName: string; unitNumber: string }[]; enabled?: boolean }): Board[] {
  const late = new Set((rent ?? []).filter((row) => rentState(row).id === "overdue").map((row) => row.unitId));
  const urgent = new Set((repairs ?? []).filter((row) => isOpenRepair(row) && row.priority === "high").map((row) => row.unitId));
  const busy = new Set([...(rent ?? []).filter((row) => late.has(row.unitId)).map((row) => row.propertyId), ...(repairs ?? []).filter((row) => urgent.has(row.unitId)).map((row) => row.propertyId)]);
  const chosen = properties.length <= MAX_BOARDS ? properties : [...properties].sort((a, b) => Number(busy.has(b.id)) - Number(busy.has(a.id))).slice(0, MAX_BOARDS);
  const results = useQueries({ queries: chosen.map((row) => ({ queryKey: ["/api/properties", row.id, "units"] as const, enabled: enabled && row.propertyType !== "hotel" })) });
  return chosen.map((property, index) => {
    const units = ((results[index].data as HeldUnit[] | undefined) ?? []).filter((unit) => unit.rentalType === "tenancy").map((unit) => ({
      ...unit, repair: urgent.has(unit.id),
      look: (late.has(unit.id) ? "overdue" : unit.held || unit.status === "reserved" ? "held" : unit.status === "vacant" ? "empty" : ending.some((row) => row.propertyName === property.name && row.unitNumber === unit.unitNumber) ? "ending" : "let") as Look,
    })).sort((a, b) => a.unitNumber.localeCompare(b.unitNumber, "en", { numeric: true }));
    return { property, units, loading: results[index].isLoading, failed: results[index].isError };
  });
}
export const isLet = (unit: { look: Look }) => unit.look !== "held" && unit.look !== "empty";

/** What a property has instead of units on leases. */
const without = ({ property, loading, failed }: Board) => failed ? "Units couldn't be loaded" : loading ? "" : property.propertyType === "hotel" ? "Hotel" : property.propertyType === "shortlet_apartment" ? "Shortlets" : "No units yet";

/** A tile for each unit, so what is late, empty or ending can be seen at once. */
export function UnitMap({ boards, total, note }: { boards: Board[]; total: number; /** Something more to say about a property. */ note?: (property: Property) => ReactNode }) {
  const weight = (board: Board) => board.units.reduce((sum, unit) => sum + (unit.look === "overdue" ? 3 : 0) + (unit.repair ? 2 : 0) + (unit.look === "let" ? 0 : 1), 0);
  const shown = boards.length > BOARDS_SHOWN ? [...boards].sort((a, b) => weight(b) - weight(a)).slice(0, BOARDS_SHOWN) : boards;
  const tile = "box-border border-[1.5px]";
  return <>
    <ul className="divide-y">{shown.map((board) => {
      const { property, units, loading } = board, more = units.length > TILES ? units.length - TILES + 1 : 0;
      return <li key={property.id} className="py-3.5">
        <div className="flex items-baseline justify-between gap-3">
          <p className="min-w-0 break-words"><Link href={`/properties/${property.id}`} className="font-semibold underline-offset-4 hover:underline max-lg:inline-block max-lg:py-2.5">{property.name}</Link> <span className="text-sm text-muted-foreground">{areaOf(property)}</span></p>
          <p className="shrink-0 text-right text-sm tabular-nums text-muted-foreground">{units.length ? `${units.filter(isLet).length} of ${units.length} let` : without(board)}{note && <span className="block">{note(property)}</span>}</p>
        </div>
        {loading && !units.length && property.propertyType !== "hotel" ? <Skeleton className="mt-2 h-[46px] w-full" /> : units.length > 0 && <ul aria-label={`Units at ${property.name}`} className="mt-2 flex flex-wrap gap-[7px]">
          {units.slice(0, more ? TILES - 1 : TILES).map((unit) => <li key={unit.id} title={`${unitName(unit.unitNumber, true)}: ${LOOKS[unit.look].label.toLowerCase()}${unit.repair ? ", urgent repair" : ""}`}
            className={cn(tile, "flex h-[46px] min-w-[54px] max-w-36 items-center justify-center gap-1 rounded-[7px] px-2 text-[15px] font-bold", LOOKS[unit.look].className)}>
            <span aria-hidden className="truncate">{shortUnit(unit.unitNumber)}</span>{unit.repair && <Wrench className={cn("h-[15px] w-[15px] shrink-0", unit.look === "overdue" ? "text-white" : "text-red-700")} strokeWidth={2.4} aria-hidden />}
            <span className="sr-only">{unitName(unit.unitNumber, true)}: {LOOKS[unit.look].label.toLowerCase()}{unit.repair && ", urgent repair"}</span></li>)}
          {more > 0 && <li className="grid h-[46px] place-items-center px-2 text-sm text-muted-foreground">+{more} more</li>}
        </ul>}
      </li>;
    })}</ul>
    {total > shown.length && <div className="border-t py-1"><TextLink href="/properties">See all {count(total, "property", "properties")}</TextLink></div>}
    {shown.some((board) => board.units.length) && <div aria-hidden className="flex flex-wrap gap-x-4 gap-y-2 border-t pt-3.5 text-sm text-muted-foreground">
      {(["let", "overdue", "ending", "held", "empty"] as const).map((key) => <span key={key} className="flex items-center gap-[7px]"><span className={cn(tile, "h-3.5 w-3.5 rounded", LOOKS[key].className)} />{LOOKS[key].label}</span>)}
      <span className="flex items-center gap-[7px]"><Wrench className="h-[15px] w-[15px] text-red-700" strokeWidth={2.4} />Urgent repair</span>
    </div>}
  </>;
}

export const TasksLoading = () => <div className="[&_div]:px-0"><RowsLoading rows={4} /></div>;
