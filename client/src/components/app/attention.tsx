import { Link } from "wouter";
import type { Tone } from "@/components/app/ui";

/** The four answers at a glance. Each one leads to its list. */
export function Glance({ items }: { items: { label: string; value: string; note: string; tone: Tone; href: string }[] }) {
  const line = { bad: "bg-red-700", due: "bg-amber-600", good: "bg-green-700", quiet: "bg-slate-300", info: "bg-primary" };
  return (
    <ul aria-label="At a glance" className="grid grid-cols-2 overflow-hidden rounded-xl border bg-card lg:grid-cols-4">
      {items.map(({ label, value, note, tone, href }, index) => (
        <li key={label} className={`min-w-0 ${index > 1 ? "border-t lg:border-t-0" : ""} ${index % 2 ? "border-l" : index ? "lg:border-l" : ""}`}>
          <Link href={href} className="relative block h-full px-4 py-3 transition-colors hover:bg-slate-50 focus-visible:-outline-offset-2"><span className={`absolute inset-y-3 left-0 w-1 rounded-r ${line[tone]}`} aria-hidden />
            <span className="block text-sm text-muted-foreground">{label}</span><span className="block break-words text-lg font-bold tabular-nums sm:text-[22px]">{value}</span><span className="block text-xs text-muted-foreground">{note}</span></Link>
        </li>
      ))}
    </ul>
  );
}
