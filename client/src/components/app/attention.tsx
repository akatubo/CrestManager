import type { ReactNode } from "react";
import { Link } from "wouter";
import type { LucideIcon } from "lucide-react";
import { TextLink, type Tone } from "@/components/app/ui";

/** How many of each kind are listed before "See all". */
export const SHOWN = 4;

/** One thing to do: what it is, who and where, and the button that deals with it. */
export function Item({ icon: Icon, tone, title, detail, amount, children }: { icon: LucideIcon; tone: Tone; title: string; detail: string; amount?: string; children: ReactNode }) {
  const colour = { bad: "bg-red-100 text-red-700", due: "bg-amber-100 text-amber-700", quiet: "bg-slate-200 text-slate-600", good: "", info: "bg-brand-100 text-brand-700" }[tone];
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
      <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${colour}`}><Icon className="h-4 w-4" aria-hidden /></span>
      <div className="min-w-0 flex-1 basis-44"><p className="break-words font-semibold leading-snug">{title}</p><p className="break-words text-sm text-muted-foreground">{detail}</p></div>
      <div className="ml-12 flex flex-1 items-center justify-between gap-3 sm:ml-0 sm:flex-none">{amount && <span className="font-semibold tabular-nums">{amount}</span>}{children}</div>
    </li>
  );
}

/** A part of the list, with the rest a tap away. */
export function Part({ title, number, all, href, children }: { title: string; number: number; all: string; href: string; children: ReactNode }) {
  return <div className="border-t first:border-t-0">
    <div className="flex items-center justify-between gap-3 bg-slate-50 px-4"><h3 className="py-2 font-sans text-sm font-semibold">{title} <span className="font-normal tabular-nums text-muted-foreground">{number}</span></h3>{number > SHOWN && <TextLink href={href}>{all}</TextLink>}</div>
    <ul className="divide-y">{children}</ul>
  </div>;
}

/** The four answers at a glance. Each one leads to its list. */
export function Glance({ items }: { items: { label: string; value: string; note: string; tone: Tone; href: string }[] }) {
  const line = { bad: "bg-red-700", due: "bg-amber-600", good: "bg-green-700", quiet: "bg-slate-300", info: "bg-primary" };
  return (
    <ul aria-label="At a glance" className="grid grid-cols-2 overflow-hidden rounded-xl border bg-card lg:grid-cols-4">
      {items.map(({ label, value, note, tone, href }, index) => (
        <li key={label} className={`min-w-0 ${index > 1 ? "border-t lg:border-t-0" : ""} ${index % 2 ? "border-l" : index ? "lg:border-l" : ""}`}>
          <Link href={href} className="relative block h-full px-4 py-3 transition-colors hover:bg-slate-50 focus-visible:-outline-offset-2"><span className={`absolute inset-y-3 left-0 w-1 rounded-r ${line[tone]}`} aria-hidden />
            <span className="block text-sm text-muted-foreground">{label}</span><span className="block break-words font-display text-lg font-semibold tabular-nums sm:text-[22px]">{value}</span><span className="block text-xs text-muted-foreground">{note}</span></Link>
        </li>
      ))}
    </ul>
  );
}
