import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "wouter";
import { BarChart3, ChevronLeft, ChevronRight, Plus, WalletCards } from "lucide-react";
import { FinancePage, QueryState, naira, selectClass, showDate, useAsk, useFinanceAction } from "@/components/finance/shared";
import { Stats, monthName, type HotelMonth } from "@/components/hotels/shared";
import { Figures } from "@/components/app/figures";
import { Empty, Section } from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { HotelPayout } from "@shared/schema";
import { useAccess } from "@/hooks/use-auth";
import { CATEGORIES, type Category } from "@shared/hotel";
import { addMonths, lagosDate } from "@shared/rent";

function Payout({ row }: { row: HotelPayout }) {
  const { ask, dialog } = useAsk();
  const reversed = row.status === "reversed", days = `${showDate(row.periodFrom)}${row.periodTo !== row.periodFrom ? ` to ${showDate(row.periodTo)}` : ""}`;
  const canReverse = useAccess().confirms(row.amount) && !reversed;
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 py-3 text-sm">
      <div className="min-w-0 flex-1 basis-56">
        <p className="font-semibold">{days}</p>
        <p className="break-words text-muted-foreground">Paid {showDate(row.paidOn)} · revenue {naira(row.revenue)}{Number(row.deductions) > 0 && `, less ${naira(row.deductions)} (${row.deductionsNote})`}{row.reference && ` · ${row.reference}`}</p>
        <p className={reversed ? "break-words text-red-700" : "text-muted-foreground"}>{reversed ? `Reversed: ${row.reversalReason}` : row.heldBy ? `Received by the ${row.heldBy}` : "Nobody has agreed who receives this yet"}</p>
      </div>
      <div className="flex w-full items-center justify-between gap-3 sm:w-auto"><span className={`order-2 ml-auto text-base font-semibold tabular-nums ${reversed ? "line-through" : ""}`}>{naira(row.amount)}</span>
        {canReverse && <Button size="sm" variant="ghost" aria-label={`Reverse the payout of ${naira(row.amount)}`} onClick={() => ask({ title: "Reverse this payout?", body: "This can't be undone. The balance between manager and landlord changes back.", confirm: `Reverse ${naira(row.amount)}`, danger: true, facts: [["Days covered", days], ["Amount", naira(row.amount)], ["Date paid", showDate(row.paidOn)]], reason: { label: "What is wrong with it?" } },
          { url: `/api/hotels/payouts/${row.id}/reverse`, body: (reason?: string) => ({ reason }), said: "Payout reversed" })}>Reverse</Button>}</div>{dialog}
    </li>
  );
}

function Codes({ view }: { view: HotelMonth }) {
  const [changes, setChanges] = useState<Record<string, Category>>({});
  const save = useFinanceAction({ success: "Codes saved", onSuccess: () => setChanges({}) });
  return (
    <Card><details><summary className="flex min-h-14 cursor-pointer items-center p-4 font-semibold">What each transaction code means</summary>
      <form className="space-y-3 border-t p-4" onSubmit={(event) => { event.preventDefault(); save.mutate({ method: "PUT", url: `/api/hotels/${view.hotel.id}/codes`, body: { codes: Object.entries(changes).map(([code, category]) => ({ code, category })) } }); }}>
        <p className="text-sm text-slate-600">A change here also corrects the reports for days already saved.</p>
        {view.codes.map((row) => <div key={row.code} className="grid items-center gap-2 text-sm sm:grid-cols-2">
          <label htmlFor={`code-${row.code}`} className="min-w-0 break-words"><span className="font-medium">{row.code}</span> {row.description}</label>
          <select id={`code-${row.code}`} className={selectClass} disabled={!view.hotel.canEdit} value={changes[row.code] ?? row.category} onChange={(event) => setChanges({ ...changes, [row.code]: event.target.value as Category })}>
            {Object.entries(CATEGORIES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
        </div>)}
        {view.hotel.canEdit && <Button type="submit" size="sm" disabled={save.isPending || !Object.keys(changes).length}>{save.isPending ? "Saving…" : "Save codes"}</Button>}
      </form></details></Card>
  );
}

export default function HotelPage() {
  const { id } = useParams();
  const access = useAccess();
  const now = lagosDate().slice(0, 7);
  const [chosen, setChosen] = useState<string>();
  const query = useQuery<HotelMonth>({ queryKey: [`/api/hotels/${id}${chosen ? `?month=${chosen}` : ""}`], staleTime: 0, placeholderData: (old) => (old?.hotel.id === id ? old : undefined) });
  const view = query.data, month = chosen ?? view?.month ?? now;
  const move = (by: number) => setChosen(addMonths(`${month}-01`, by).slice(0, 7));
  const edit = view?.hotel.canEdit;
  const started = !!view && (view.days.length > 0 || view.codes.length > 0 || view.missing.count > 0 || view.payouts.length > 0);
  return (
    <FinancePage title={view?.hotel.name ?? "Hotel"} subtitle="Daily figures and payouts" current="/hotels"
      action={edit && <Button asChild><Link href={`/hotels/${id}/day`}><Plus aria-hidden />Add a day</Link></Button>}>
      <QueryState query={query}>
        {view && <div className="space-y-5">
          <div className="flex flex-wrap gap-2 empty:hidden">
            {access.can("confirm_money") && <Button asChild variant="outline"><Link href={`/hotels/${id}/payout`}><WalletCards aria-hidden />Record payout</Link></Button>}
            {access.sees("hotels") && <Button asChild variant="outline"><Link href={`/hotels/${id}/reports`}><BarChart3 aria-hidden />Reports</Link></Button>}
          </div>

          {view.missing.count > 0 && <Card className="border-amber-400"><CardContent className="space-y-2 p-4 text-sm">
            <p className="font-semibold">{view.missing.count} day{view.missing.count === 1 ? "" : "s"} without figures</p>
            <ul className="flex flex-wrap gap-x-4 gap-y-2">{view.missing.first.map((day) => <li key={day}>{edit ? <Link href={`/hotels/${id}/day?date=${day}`} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4 lg:min-h-0">{showDate(day)}</Link> : showDate(day)}</li>)}
              {view.missing.count > view.missing.first.length && <li className="text-slate-600">and {view.missing.count - view.missing.first.length} more</li>}</ul>
          </CardContent></Card>}

          <section className="space-y-3" aria-label="Daily figures">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-semibold">{monthName(month)}</h2>
              <div className="flex gap-2"><Button size="icon" variant="outline" aria-label="Previous month" onClick={() => move(-1)}><ChevronLeft className="h-4 w-4" /></Button><Button size="icon" variant="outline" aria-label="Next month" disabled={month >= now} onClick={() => move(1)}><ChevronRight className="h-4 w-4" /></Button></div>
            </div>
            {view.days.length ? <>
              <Stats items={[["Revenue", naira(view.total.revenue)], ["Occupancy", `${view.total.occupancy}%`], ["Average daily rate", naira(view.total.adr)], ["Revenue per available room", naira(view.total.revpar)]]} />
              <Figures first="Day" rows={[...view.days].reverse()} rowKey={(row) => row.day} name={(row) => <Link href={`/hotels/${id}/day?date=${row.day}`} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4 md:min-h-0">{showDate(row.day)}</Link>}
                columns={[{ label: "Revenue", show: (row) => naira(row.totals.revenue), strong: true }, { label: "Rooms", show: (row) => `${row.sold} of ${row.rooms - row.outOfOrder}` }, { label: "Occupancy", show: (row) => `${row.totals.occupancy}%` }, { label: "Average rate", show: (row) => naira(row.totals.adr) }]} />
            </> : <Card><CardContent className="p-6 text-center text-sm text-slate-600">{started ? "No figures for this month." : edit ? "Start by adding a day. You can upload the hotel's Opera reports or type the figures in." : "The manager hasn't added any figures yet."}</CardContent></Card>}
          </section>

          <Section flush title="Payouts from the hotel" note="Only payouts change what the manager and landlord owe each other.">{view.payouts.length ? <ul className="divide-y">{view.payouts.map((row) => <Payout key={row.id} row={row} />)}</ul> : <Empty icon={WalletCards} title="No payouts recorded yet" />}</Section>
          {view.codes.length > 0 && <Codes view={view} />}
        </div>}
      </QueryState>
    </FinancePage>
  );
}
