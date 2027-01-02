import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FinancePage, QueryState, naira } from "@/components/finance/shared";
import { Field } from "@/components/shortlets/shared";
import { Figures, Headline } from "@/components/app/figures";
import { addDays, addMonths, lagosDate } from "@shared/rent";
import { SOURCES } from "@shared/shortlet";
import { unitName } from "@shared/places";

type Row = { nights: number; stays: number; available: number | null; occupancy: number | null; averageRate: string; income: string };
type Report = { total: Row; byUnit: (Row & { unitId: string; unitNumber: string; propertyName: string })[]; bySource: (Row & { source: keyof typeof SOURCES })[] };

function Table({ title, first, rows }: { title: string; first: string; rows: (Row & { key: string; name: string; note?: string })[] }) {
  return <Figures title={title} first={first} rows={rows} rowKey={(row) => row.key} empty="No bookings in these dates." name={(row) => <>{row.name}{row.note && <span className="block text-sm font-normal text-muted-foreground">{row.note}</span>}</>}
    columns={[{ label: "Income", show: (row) => naira(row.income), strong: true }, { label: "Nights", show: (row) => row.nights }, rows.some((row) => row.occupancy !== null) && { label: "Occupancy", show: (row) => `${row.occupancy}%` }, { label: "Average night", show: (row) => row.nights ? naira(row.averageRate) : "—" }]} />;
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
          <Headline items={[["Income received", naira(data.total.income)], ["Occupancy", `${data.total.occupancy}%`], ["Average night", data.total.nights ? naira(data.total.averageRate) : "—"], ["Nights booked", `${data.total.nights} of ${data.total.available}`]]} />
          <Table title="By unit" first="Unit" rows={data.byUnit.map((row) => ({ ...row, key: row.unitId, name: unitName(row.unitNumber, true), note: row.propertyName }))} />
          <Table title="By booking source" first="Source" rows={data.bySource.map((row) => ({ ...row, key: row.source, name: SOURCES[row.source] }))} />
          <p className="text-sm text-slate-600">Nights count when the guest stays. Income counts when it was recorded, before management fees, and leaves out cleaning fees the manager keeps and deposits being held. Closed dates don't count against occupancy. The average night uses the price of the stay after refunds, without cleaning.</p>
        </div>}
      </QueryState>}
    </FinancePage>
  );
}
