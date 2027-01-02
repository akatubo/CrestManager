import { money, shiftMonth, showMonth } from "@/lib/format";
import type { RentRow } from "@/lib/records";
import { cn } from "@/lib/utils";

const short = (value: number) => value >= 1e6 ? `₦${+(value / 1e6).toFixed(1)}m` : value >= 1e3 ? `₦${Math.round(value / 1e3)}k` : money(value);

/** Rent due in the six months up to this one, and how much of it is paid. Plain HTML, so it costs nothing to load. */
export function RentTrend({ rows, month, className }: { rows: RentRow[]; month: string; className?: string }) {
  const points = Array.from({ length: 6 }, (_, index) => {
    const at = shiftMonth(month, index - 5), due = rows.filter((row) => row.period === at && row.status !== "cancelled");
    const all = due.reduce((sum, row) => sum + Number(row.amount), 0);
    return { month: at, due: all, paid: all - due.reduce((sum, row) => sum + Number(row.remaining), 0) };
  });
  const most = Math.max(...points.map((point) => point.due), 1);
  return (
    <figure className={cn("flex min-w-0 flex-col rounded-2xl bg-brand-50 p-4 sm:p-5", className)}>
      <figcaption className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1"><h2 className="text-[17px]">Rent by month due</h2>
        <span aria-hidden className="flex gap-x-4 text-sm text-muted-foreground"><span className="flex items-center gap-2"><span className="h-3 w-3 rounded-[3px] bg-primary" />Paid</span><span className="flex items-center gap-2"><span className="h-3 w-3 rounded-[3px] border border-red-300 bg-red-200" />Still owed</span></span></figcaption>
      {points.some((point) => point.due) ? <div aria-hidden className="flex min-h-44 flex-1 items-stretch gap-2 sm:gap-4">
        {points.map(({ month, due, paid }) => (
          <div key={month} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1.5">
            <span className="text-[13px] font-semibold tabular-nums">{due ? short(due) : "—"}</span>
            <div className={cn("relative w-full max-w-[54px] overflow-hidden rounded-t-[5px]", due > paid && "border border-b-0 border-red-300 bg-red-200")} style={{ height: `${due ? Math.max(4, (due / most) * 72) : 0}%` }}>
              <div className="absolute inset-x-0 bottom-0 bg-primary" style={{ height: `${due ? Math.min(100, (paid / due) * 100) : 0}%` }} />
            </div>
            <span className="text-[13px] text-muted-foreground">{showMonth(month, true)}</span>
          </div>))}
      </div> : <p className="grid min-h-32 flex-1 place-items-center text-center text-sm text-muted-foreground">No rent due yet. This fills in as rent falls due.</p>}
      <table className="sr-only"><caption>Rent by the month it was due</caption><thead><tr><th>Month</th><th>Due</th><th>Paid so far</th></tr></thead>
        <tbody>{points.map((point) => <tr key={point.month}><th>{showMonth(point.month)}</th><td>{money(point.due)}</td><td>{money(point.paid)}</td></tr>)}</tbody></table>
    </figure>
  );
}
