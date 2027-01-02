import { money, showMonth } from "@/lib/format";

export type MonthPoint = { month: string; due: number; paid: number };
const short = (value: number) => value >= 1e6 ? `₦${+(value / 1e6).toFixed(1)}m` : value >= 1e3 ? `₦${Math.round(value / 1e3)}k` : money(value);

/** Rent due each month, and how much of it has been paid. Plain HTML, so it costs nothing to load. */
export function RentTrend({ points }: { points: MonthPoint[] }) {
  const most = Math.max(...points.map((point) => point.due), 1);
  return (
    <figure>
      <div aria-hidden className="flex h-44 items-end gap-2 sm:gap-4">
        {points.map(({ month, due, paid }) => (
          <div key={month} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5">
            <span className="text-xs tabular-nums text-muted-foreground">{due ? short(due) : "—"}</span>
            <div className="relative w-full max-w-14 overflow-hidden rounded-t-md border border-b-0 border-clay bg-[repeating-linear-gradient(45deg,transparent_0_4px,rgba(181,118,74,.22)_4px_6px)]" style={{ height: `${due ? Math.max(4, (due / most) * 75) : 0}%` }}>
              <div className="absolute inset-x-0 bottom-0 bg-primary" style={{ height: `${due ? Math.min(100, (paid / due) * 100) : 0}%` }} />
            </div>
            <span className="text-xs font-medium">{showMonth(month, true)}</span>
          </div>
        ))}
      </div>
      <figcaption aria-hidden className="mt-3 flex flex-wrap gap-x-5 gap-y-1 border-t pt-3 text-sm text-muted-foreground">
        <span className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm bg-primary" />Paid</span>
        <span className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm border border-clay bg-[repeating-linear-gradient(45deg,transparent_0_2px,rgba(181,118,74,.4)_2px_3px)]" />Not paid yet</span>
      </figcaption>
      <table className="sr-only"><caption>Rent by the month it was due</caption><thead><tr><th>Month</th><th>Due</th><th>Paid so far</th></tr></thead>
        <tbody>{points.map((point) => <tr key={point.month}><th>{showMonth(point.month)}</th><td>{money(point.due)}</td><td>{money(point.paid)}</td></tr>)}</tbody></table>
    </figure>
  );
}
