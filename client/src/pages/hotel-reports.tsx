import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "wouter";
import { FinancePage, QueryState, naira, showDate } from "@/components/finance/shared";
import { Stats, monthName, type HotelReport } from "@/components/hotels/shared";
import { Field } from "@/components/shortlets/shared";
import { Card, CardContent } from "@/components/ui/card";
import { CATEGORIES, LEDGERS, PAYMENTS, type LedgerName } from "@shared/hotel";
import { addMonths, lagosDate } from "@shared/rent";

const cell = "px-3 py-2 text-right whitespace-nowrap";
const List = ({ title, rows, note }: { title: string; rows: [string, string][]; note?: string }) => (
  <Card><CardContent className="p-5"><h2 className="mb-3 font-semibold">{title}</h2>
    <dl className="space-y-2 text-sm">{rows.map(([label, value]) => <div key={label} className="flex justify-between gap-4"><dt className="min-w-0">{label}</dt><dd className="whitespace-nowrap font-semibold">{naira(value)}</dd></div>)}</dl>
    {note && <p className="mt-3 text-xs text-slate-600">{note}</p>}</CardContent></Card>
);

export default function HotelReports() {
  const { id } = useParams();
  const today = lagosDate();
  const [from, setFrom] = useState(addMonths(`${today.slice(0, 7)}-01`, -5));
  const [to, setTo] = useState(today);
  const ready = !!from && !!to && from <= to;
  const report = useQuery<HotelReport>({ queryKey: [`/api/hotels/${id}/report?from=${from}&to=${to}`], enabled: ready, staleTime: 0 });
  const data = report.data, total = data?.total;
  const partial = !!total && total.withTransactions < total.days;
  return (
    <FinancePage title="Hotel reports" subtitle={data?.hotel.name ?? "Hotel"} current="/hotels">
      <div className="mb-5 grid grid-cols-[repeat(2,minmax(0,1fr))] gap-3 sm:max-w-md">
        <Field id="from" label="From" type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
        <Field id="to" label="To" type="date" value={to} onChange={(event) => setTo(event.target.value)} />
      </div>
      {!ready ? <p className="text-sm text-slate-600">The end date must be on or after the start date.</p> : <QueryState query={report} empty={!!total && !total.days && !Number(total.paidOut) && "No figures in these dates."}>
        {data && total && <div className="space-y-5">
          <Stats items={[["Revenue", naira(total.revenue)], ["Occupancy", `${total.occupancy}%`], ["Average daily rate", naira(total.adr)], ["Revenue per available room", naira(total.revpar)]]} />
          <Card><CardContent className="overflow-x-auto p-0"><table className="w-full text-sm">
            <caption className="px-3 py-3 text-left font-semibold">By month</caption>
            <thead className="border-y bg-slate-50"><tr><th scope="col" className="px-3 py-2 text-left">Month</th><th scope="col" className={cell}>Days</th><th scope="col" className={cell}>Revenue</th><th scope="col" className={cell}>Occupancy</th><th scope="col" className={cell}>Average rate</th><th scope="col" className={cell}>Per available room</th><th scope="col" className={cell}>Paid out</th></tr></thead>
            <tbody className="divide-y">{[...data.byMonth].reverse().map((row) => <tr key={row.month}><th scope="row" className="whitespace-nowrap px-3 py-2 text-left font-medium">{monthName(row.month)}</th><td className={cell}>{row.days}</td><td className={`${cell} font-semibold`}>{naira(row.revenue)}</td><td className={cell}>{row.days ? `${row.occupancy}%` : "—"}</td><td className={cell}>{row.days ? naira(row.adr) : "—"}</td><td className={cell}>{row.days ? naira(row.revpar) : "—"}</td><td className={cell}>{naira(row.paidOut)}</td></tr>)}</tbody>
          </table></CardContent></Card>
          <div className="grid gap-5 md:grid-cols-2">
            <List title="Where the money came from" rows={[["Rooms", total.roomRevenue], ["Food and drink", total.food], ["Other", total.other], ["Tax or service charge, not revenue", total.tax]]} note={partial ? `${total.days - total.withTransactions} of ${total.days} days have no transactions report, so only their room revenue is counted.` : undefined} />
            <List title="How guests paid" rows={PAYMENTS.map((key) => [CATEGORIES[key], total.payments[key]])} />
            <List title="Payouts" rows={[["Received from the hotel", total.paidOut], ...(total.fees === null ? [] : [["Management fees", total.fees] as [string, string]])]} note="Counted on the date they were recorded, as on the statement." />
            {data.ledgers && <List title={`Ledger balances, ${showDate(data.ledgers.day)}`} rows={(Object.keys(LEDGERS) as LedgerName[]).flatMap((name): [string, string][] => { const row = data.ledgers!.balances[name]; return row ? [[LEDGERS[name], row.closing]] : []; })} note="A minus means the hotel owes it, such as deposits for stays still to come." />}
          </div>
          <p className="text-sm text-slate-600">These figures come from the hotel's own reports. Occupancy and revenue per available room leave out rooms that are out of order. Nothing here changes what the manager and landlord owe each other; only payouts do.</p>
        </div>}
      </QueryState>}
    </FinancePage>
  );
}
