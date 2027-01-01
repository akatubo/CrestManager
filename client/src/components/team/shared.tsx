import type { ReactNode } from "react";
import { Link } from "wouter";
import { Activity, Building2, FolderOpen, Gauge, Users } from "lucide-react";
import { Header } from "@/components/layout/header";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { useAccess } from "@/hooks/use-auth";
import type { Permissions, Reports, TeamRole } from "@shared/team";

export type Member = {
  id: string; name: string; email: string; role: TeamRole; status: "active" | "suspended";
  /** Only the company's main account is sent these. */
  permissions?: Permissions; reports?: Reports; confirmLimit?: string;
  portfolioIds: string[]; propertyIds: string[]; viaPortfolio: string[];
};
export type Portfolio = { id: string; name: string; propertyIds: string[] };
export type Team = {
  owner: boolean; copyAlerts: boolean | null; members: Member[]; portfolios: Portfolio[];
  properties: { id: string; name: string }[]; leads: { propertyId: string; userId: string }[];
};

/** Everything someone looks after, however they were given it. */
export const reachOf = (member: Member) => Array.from(new Set([...member.propertyIds, ...member.viaPortfolio]));
export const countOf = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

const TABS = [
  { href: "/team", label: "People", icon: Users },
  { href: "/team/portfolios", label: "Portfolios", icon: FolderOpen },
  { href: "/team/properties", label: "Who looks after what", icon: Building2 },
  { href: "/team/workload", label: "Workload", icon: Gauge },
  { href: "/team/activity", label: "Activity", icon: Activity },
];

export function TeamPage({ title, subtitle, current, children }: { title: string; subtitle: string; current?: string; children: ReactNode }) {
  const { team } = useAccess();
  return (
    <div className="app-container">
      <Header title={title} subtitle={subtitle} showBack bgColor="bg-manager" />
      <main className="mx-auto max-w-5xl px-4 py-6 pb-24 md:px-8">
        {!team && <nav aria-label="Team" className="mb-6 flex flex-wrap gap-2">
          {TABS.map(({ href, label, icon: Icon }) => (
            <Link key={href} href={href} aria-current={href === current ? "page" : undefined}
              className={`inline-flex items-center gap-2 rounded-full border px-3 py-2 text-sm font-medium ${href === current ? "border-slate-900 bg-slate-900 text-white" : "bg-white text-slate-700 hover:bg-slate-50"}`}>
              <Icon className="h-4 w-4" />{label}
            </Link>
          ))}
        </nav>}
        {children}
      </main>
      <BottomNavigation role="property_manager" active="" />
    </div>
  );
}

/** A list of tick boxes, for choosing properties or portfolios. */
export function Ticks({ legend, items, chosen, change, empty, note }: {
  legend: string; items: { id: string; name: string }[]; chosen: string[]; change: (ids: string[]) => void; empty: string; note?: (id: string) => string | undefined;
}) {
  return (
    <fieldset><legend className="mb-2 text-sm font-medium">{legend}</legend>
      {items.length ? <div className="grid max-h-72 gap-x-4 overflow-y-auto rounded-lg border p-2 sm:grid-cols-2">
        {items.map(({ id, name }) => <label key={id} className="flex cursor-pointer items-start gap-3 rounded p-2 text-sm hover:bg-slate-50">
          <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0" checked={chosen.includes(id)} onChange={(event) => change(event.target.checked ? [...chosen, id] : chosen.filter((other) => other !== id))} />
          <span className="min-w-0 break-words">{name}{note?.(id) && <span className="block text-xs text-slate-600">{note(id)}</span>}</span></label>)}
      </div> : <p className="text-sm text-slate-600">{empty}</p>}
    </fieldset>
  );
}
