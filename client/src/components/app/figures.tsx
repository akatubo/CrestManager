import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type Column<T> = { label: string; show: (row: T) => ReactNode; strong?: boolean; /** Words rather than a figure. */ text?: boolean };

/**
 * A table of figures. On phones each row becomes a short list of names and
 * values, so nothing has to be scrolled sideways. Printing always uses the table.
 */
export function Figures<T>({ title, first, rows, rowKey, name, columns, empty, foot, className }: {
  title?: string; /** What the first column holds. */ first: string; rows: T[]; rowKey: (row: T) => string; name: (row: T) => ReactNode; columns: (Column<T> | false)[]; empty?: string; foot?: { name: ReactNode; values: ReactNode[] }; className?: string;
}) {
  const shown = columns.filter((column): column is Column<T> => !!column);
  const side = (column: Column<T>) => column.text ? "text-left" : "whitespace-nowrap text-right tabular-nums";
  return (
    <section aria-label={title ?? first} className={cn("overflow-hidden rounded-xl border bg-card text-sm print:rounded-none", className)}>
      {title && <h2 className="border-b px-4 py-3 text-base font-semibold">{title}</h2>}
      {!rows.length && !foot ? <p className="px-4 py-6 text-muted-foreground">{empty ?? "Nothing to show."}</p> : <>
        <ul className="divide-y md:hidden print:hidden">
          {rows.map((row) => <li key={rowKey(row)} className="px-4 py-3"><div className="break-words font-semibold">{name(row)}</div>
            <dl className="mt-1">{shown.map((column) => <div key={column.label} className="flex justify-between gap-4 py-1"><dt className="shrink-0 text-muted-foreground">{column.label}</dt><dd className={cn("min-w-0 break-words text-right tabular-nums", column.strong && "font-semibold")}>{column.show(row)}</dd></div>)}</dl></li>)}
          {foot && <li className="bg-slate-50 px-4 py-3 font-semibold"><div>{foot.name}</div><dl className="mt-1">{foot.values.map((value, index) => value != null && <div key={index} className="flex justify-between gap-4 py-1"><dt>{shown[index].label}</dt><dd className="text-right tabular-nums">{value}</dd></div>)}</dl></li>}
        </ul>
        <table className="hidden w-full md:table print:table">
          <thead className="border-b bg-slate-50 text-muted-foreground"><tr><th scope="col" className="px-4 py-2.5 text-left font-medium">{first}</th>{shown.map((column) => <th key={column.label} scope="col" className={cn("px-4 py-2.5 font-medium", side(column))}>{column.label}</th>)}</tr></thead>
          <tbody className="divide-y">{rows.map((row) => <tr key={rowKey(row)}><th scope="row" className="px-4 py-3 text-left font-medium">{name(row)}</th>{shown.map((column) => <td key={column.label} className={cn("px-4 py-3", side(column), column.strong && "font-semibold")}>{column.show(row)}</td>)}</tr>)}</tbody>
          {foot && <tfoot className="border-t bg-slate-50 font-semibold"><tr><th scope="row" className="px-4 py-3 text-left">{foot.name}</th>{foot.values.map((value, index) => <td key={index} className={cn("px-4 py-3", side(shown[index]))}>{value}</td>)}</tr></tfoot>}
        </table>
      </>}
    </section>
  );
}

/** A few headline figures in one strip, divided by lines. */
export const Headline = ({ items }: { items: readonly (readonly [string, ReactNode])[] }) => (
  <dl className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-px overflow-hidden rounded-xl border bg-border lg:grid-cols-[repeat(4,minmax(0,1fr))] [&>*:last-child:nth-child(odd)]:col-span-2 lg:[&>*:last-child:nth-child(odd)]:col-span-1">
    {items.map(([label, value]) => <div key={label} className="bg-card p-4"><dt className="text-sm text-muted-foreground">{label}</dt><dd className="mt-0.5 break-words text-lg font-semibold tabular-nums">{value}</dd></div>)}
  </dl>
);
