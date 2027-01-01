import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "wouter";
import { BarChart3, ChevronLeft, ChevronRight, Plus, WalletCards } from "lucide-react";
import { FinancePage, QueryState, naira, selectClass, showDate, useFinanceAction } from "@/components/finance/shared";
import { Stats, monthName, type HotelMonth } from "@/components/hotels/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { HotelPayout } from "@shared/schema";
import { useAccess } from "@/hooks/use-auth";
import { CATEGORIES, type Category } from "@shared/hotel";
import { addMonths, lagosDate } from "@shared/rent";

const cell = "px-3 py-2 text-right whitespace-nowrap";

function Payout({ row }: { row: HotelPayout }) {
  const [reversing, setReversing] = useState(false), [reason, setReason] = useState("");
  const reverse = useFinanceAction({ success: "Payout reversed", onSuccess: () => setReversing(false) });
  const reversed = row.status === "reversed";
  const canReverse = useAccess().confirms(row.amount) && !reversed;
  return (
    <li className="space-y-2 p-4 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className={`font-semibold ${reversed ? "line-through" : ""}`}>{naira(row.amount)}</p>
          <p className="text-slate-600">{showDate(row.periodFrom)}{row.periodTo !== row.periodFrom && ` to ${showDate(row.periodTo)}`} · paid {showDate(row.paidOn)}</p>
          <p className="break-words text-slate-600">Revenue {naira(row.revenue)}{Number(row.deductions) > 0 && `, less ${naira(row.deductions)} (${row.deductionsNote})`}{row.reference && ` · ref ${row.reference}`}</p>
          <p className="text-slate-600">{reversed ? `Reversed: ${row.reversalReason}` : row.heldBy ? `Received by the ${row.heldBy}` : "Nobody has agreed who receives this yet"}</p>
        </div>
        {canReverse && <Button size="sm" variant="ghost" aria-expanded={reversing} onClick={() => setReversing(!reversing)}>Reverse</Button>}
      </div>
      {reversing && <form className="flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); reverse.mutate({ url: `/api/hotels/payouts/${row.id}/reverse`, body: { reason } }); }}>
        <Input aria-label="Reason" placeholder="Why is it wrong?" required minLength={3} maxLength={500} className="flex-1 basis-40" value={reason} onChange={(event) => setReason(event.target.value)} />
        <Button size="sm" type="submit" variant="destructive" disabled={reverse.isPending}>Reverse payout</Button></form>}
    </li>
  );
}

function Codes({ view }: { view: HotelMonth }) {
  const [changes, setChanges] = useState<Record<string, Category>>({});
  const save = useFinanceAction({ success: "Codes saved", onSuccess: () => setChanges({}) });
  return (
    <Card><details><summary className="cursor-pointer p-4 font-semibold">What each transaction code means</summary>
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
    <FinancePage title={view?.hotel.name ?? "Hotel"} subtitle="Daily figures and payouts" current="/hotels">
      <QueryState query={query}>
        {view && <div className="space-y-5">
          <div className="flex flex-wrap gap-2">
            {edit && <Link href={`/hotels/${id}/day`}><Button><Plus className="mr-2 h-4 w-4" />Add a day</Button></Link>}
            {access.can("confirm_money") && <Link href={`/hotels/${id}/payout`}><Button variant={edit ? "outline" : "default"}><WalletCards className="mr-2 h-4 w-4" />Record payout</Button></Link>}
            {access.sees("hotels") && <Link href={`/hotels/${id}/reports`}><Button variant="outline"><BarChart3 className="mr-2 h-4 w-4" />Reports</Button></Link>}
          </div>

          {view.missing.count > 0 && <Card className="border-amber-400"><CardContent className="space-y-2 p-4 text-sm">
            <p className="font-semibold">{view.missing.count} day{view.missing.count === 1 ? "" : "s"} without figures</p>
            <ul className="flex flex-wrap gap-x-4 gap-y-2">{view.missing.first.map((day) => <li key={day}>{edit ? <Link href={`/hotels/${id}/day?date=${day}`} className="text-blue-700 underline">{showDate(day)}</Link> : showDate(day)}</li>)}
              {view.missing.count > view.missing.first.length && <li className="text-slate-600">and {view.missing.count - view.missing.first.length} more</li>}</ul>
          </CardContent></Card>}

          <section className="space-y-3" aria-label="Daily figures">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-semibold">{monthName(month)}</h2>
              <div className="flex gap-2"><Button size="icon" variant="outline" aria-label="Previous month" onClick={() => move(-1)}><ChevronLeft className="h-4 w-4" /></Button><Button size="icon" variant="outline" aria-label="Next month" disabled={month >= now} onClick={() => move(1)}><ChevronRight className="h-4 w-4" /></Button></div>
            </div>
            {view.days.length ? <>
              <Stats items={[["Revenue", naira(view.total.revenue)], ["Occupancy", `${view.total.occupancy}%`], ["Average daily rate", naira(view.total.adr)], ["Revenue per available room", naira(view.total.revpar)]]} />
              <Card><CardContent className="overflow-x-auto p-0"><table className="w-full text-sm">
                <thead className="border-b bg-slate-50"><tr><th scope="col" className="px-3 py-2 text-left">Day</th><th scope="col" className={cell}>Revenue</th><th scope="col" className={cell}>Rooms</th><th scope="col" className={cell}>Occupancy</th><th scope="col" className={cell}>Average rate</th></tr></thead>
                <tbody className="divide-y">{[...view.days].reverse().map((row) => <tr key={row.day}>
                  <th scope="row" className="whitespace-nowrap px-3 py-2 text-left font-medium"><Link href={`/hotels/${id}/day?date=${row.day}`} className="text-blue-700 underline">{showDate(row.day)}</Link></th>
                  <td className={`${cell} font-semibold`}>{naira(row.totals.revenue)}</td><td className={cell}>{row.sold} of {row.rooms - row.outOfOrder}</td><td className={cell}>{row.totals.occupancy}%</td><td className={cell}>{naira(row.totals.adr)}</td></tr>)}</tbody>
              </table></CardContent></Card>
            </> : <Card><CardContent className="p-6 text-center text-sm text-slate-600">{started ? "No figures for this month." : edit ? "Start by adding a day. You can upload the hotel's Opera reports or type the figures in." : "The manager hasn't added any figures yet."}</CardContent></Card>}
          </section>

          <section aria-label="Payouts" className="space-y-3"><h2 className="font-semibold">Payouts from the hotel</h2>
            <Card>{view.payouts.length ? <ul className="divide-y">{view.payouts.map((row) => <Payout key={row.id} row={row} />)}</ul>
              : <CardContent className="p-6 text-center text-sm text-slate-600">No payouts recorded yet. Only payouts change what the manager and landlord owe each other.</CardContent>}</Card>
          </section>
          {view.codes.length > 0 && <Codes view={view} />}
        </div>}
      </QueryState>
    </FinancePage>
  );
}
