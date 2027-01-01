import type { ReactNode } from "react";
import { Page, PageTabs } from "@/components/app/ui";
import { Header } from "@/components/layout/header";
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

const TABS = [["/team", "People"], ["/team/portfolios", "Portfolios"], ["/team/properties", "Properties"], ["/team/workload", "Workload"], ["/team/activity", "Activity"]] as const;

export function TeamPage({ title, subtitle, current, action, children }: { title: string; subtitle?: string; current?: string; action?: ReactNode; children: ReactNode }) {
  const { team } = useAccess();
  return (
    <div className="app-container">
      <Header title={title} subtitle={subtitle} showBack action={action} />
      <Page className="max-w-5xl">{!team && <PageTabs label="Team" tabs={TABS.map(([href, label]) => ({ href, label, here: href === current }))} />}<div>{children}</div></Page>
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
        {items.map(({ id, name }) => <label key={id} className="flex min-h-11 cursor-pointer items-start gap-3 rounded p-2 text-sm hover:bg-slate-50">
          <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-primary" checked={chosen.includes(id)} onChange={(event) => change(event.target.checked ? [...chosen, id] : chosen.filter((other) => other !== id))} />
          <span className="min-w-0 break-words">{name}{note?.(id) && <span className="block text-xs text-muted-foreground">{note(id)}</span>}</span></label>)}
      </div> : <p className="text-sm text-muted-foreground">{empty}</p>}
    </fieldset>
  );
}
