import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FinancePage, QueryState, naira } from "@/components/finance/shared";
import { Field } from "@/components/shortlets/shared";
import { Card, CardContent } from "@/components/ui/card";
import { addDays, addMonths, lagosDate } from "@shared/rent";
import { SOURCES } from "@shared/shortlet";

type Row = { nights: number; stays: number; available: number | null; occupancy: number | null; averageRate: string; income: string };
type Report = { total: Row; byUnit: (Row & { unitId: string; unitNumber: string; propertyName: string })[]; bySource: (Row & { source: keyof typeof SOURCES })[] };
const cell = "px-3 py-2 text-right whitespace-nowrap";

function Table({ title, first, rows }: { title: string; first: string; rows: (Row & { key: string; name: string; note?: string })[] }) {
  const occupancy = rows.some((row) => row.occupancy !== null);
  return (
    <Card><CardContent className="overflow-x-auto p-0"><table className="w-full text-sm">
      <caption className="px-3 py-3 text-left font-semibold">{title}</caption>
      <thead className="border-y bg-slate-50"><tr><th scope="col" className="px-3 py-2 text-left">{first}</th><th scope="col" className={cell}>Income</th><th scope="col" className={cell}>Nights</th>{occupancy && <th scope="col" className={cell}>Occupancy</th>}<th scope="col" className={cell}>Average night</th></tr></thead>
      <tbody className="divide-y">{rows.map((row) => <tr key={row.key}><td className="min-w-28 px-3 py-2">{row.name}{row.note && <span className="block text-xs text-slate-600">{row.note}</span>}</td><td className={`${cell} font-semibold`}>{naira(row.income)}</td><td className={cell}>{row.nights}</td>{occupancy && <td className={cell}>{row.occupancy}%</td>}<td className={cell}>{row.nights ? naira(row.averageRate) : "—"}</td></tr>)}
        {!rows.length && <tr><td colSpan={5} className="px-3 py-4 text-slate-600">No bookings in these dates.</td></tr>}</tbody>
    </table></CardContent></Card>
  );
}

export default function ShortletReports() {
  const first = `${lagosDate().slice(0, 7)}-01`;
  const [from, setFrom] = useState(first);
  const [to, setTo] = useState(addDays(addMonths(first, 1), -1));
  const ready = !!from && !!to && from <= to;
  const report = useQuery<Report>({ queryKey: [`/api/shortlets/reports?from=${from}&to=${to}`], enabled: ready, staleTime: 0 });
  const data = report.data;
  return (
    <FinancePage title="Shortlet reports" subtitle="Occupancy, rates and income" current="/shortlets">
      <div className="mb-5 grid grid-cols-[repeat(2,minmax(0,1fr))] gap-3 sm:max-w-md">
        <Field id="from" label="From" type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
        <Field id="to" label="To" type="date" value={to} onChange={(event) => setTo(event.target.value)} />
      </div>
      {!ready ? <p className="text-sm text-slate-600">The end date must be on or after the start date.</p> : <QueryState query={report} empty={!!data && !data.byUnit.length && "No shortlet units yet."}>
        {data && <div className="space-y-5">
          <dl className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-3 lg:grid-cols-[repeat(4,minmax(0,1fr))]">
            {([["Income received", naira(data.total.income)], ["Occupancy", `${data.total.occupancy}%`], ["Average night", data.total.nights ? naira(data.total.averageRate) : "—"], ["Nights booked", `${data.total.nights} of ${data.total.available}`]] as const).map(([label, value]) => <div key={label} className="rounded-xl border bg-white p-4"><dt className="text-sm text-slate-600">{label}</dt><dd className="mt-1 break-words text-lg font-bold">{value}</dd></div>)}
          </dl>
          <Table title="By unit" first="Unit" rows={data.byUnit.map((row) => ({ ...row, key: row.unitId, name: `Unit ${row.unitNumber}`, note: row.propertyName }))} />
          <Table title="By booking source" first="Source" rows={data.bySource.map((row) => ({ ...row, key: row.source, name: SOURCES[row.source] }))} />
          <p className="text-sm text-slate-600">Nights count when the guest stays. Income counts when it was recorded, before management fees, and leaves out cleaning fees the manager keeps and deposits being held. Closed dates don't count against occupancy. The average night uses the price of the stay after refunds, without cleaning.</p>
        </div>}
      </QueryState>}
    </FinancePage>
  );
}
