import { useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { QueryState, naira, selectClass } from "@/components/finance/shared";
import { Figures } from "@/components/app/figures";
import { Field } from "@/components/shortlets/shared";
import { TeamPage, type Team } from "@/components/team/shared";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { showTime } from "@/lib/format";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest } from "@/lib/queryClient";
import { TEAM_ROLES, type TeamRole } from "@shared/team";

type Load = { properties: number; overdueCount: number; overdueAmount: string; openRepairs: number; leasesEnding: number };
type Workload = { people: (Load & { id: string; name: string; role: TeamRole })[]; unassigned: Load };
type Entry = { id: number; actorId: string; actorName: string; action: string; detail: string | null; createdAt: string; propertyName: string | null };

export function TeamWorkload() {
  const query = useQuery<Workload>({ queryKey: ["/api/team/workload"], staleTime: 0 });
  const data = query.data;
  const late = (row: Load) => row.overdueCount ? `${naira(row.overdueAmount)} (${row.overdueCount} late)` : "None";
  return (
    <TeamPage title="Workload" subtitle="What each person is carrying" current="/team/workload">
      <QueryState query={query}>{data && <div className="space-y-4">
        <Figures<Load & { id?: string; name?: string; role?: TeamRole }> first="Person" rows={[...data.people, data.unassigned]} rowKey={(row) => row.id ?? "nobody"}
          name={(row) => row.id ? <><Link href={`/team/people/${row.id}`} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4 md:min-h-0">{row.name}</Link><span className="block text-sm font-normal text-muted-foreground">{TEAM_ROLES[row.role!]}</span></> : "Not assigned to anyone"}
          columns={[{ label: "Properties", show: (row) => row.properties }, { label: "Overdue rent", show: late }, { label: "Open repairs", show: (row) => row.openRepairs }, { label: "Leases ending", show: (row) => row.leasesEnding }]} />
        <p className="text-sm text-slate-600">Leases ending covers the next 90 days and any already past their end date. A property shared by two people counts for both.</p>
      </div>}</QueryState>
    </TeamPage>
  );
}


export function TeamActivity() {
  const { user } = useAuth();
  const team = useQuery<Team>({ queryKey: ["/api/team"] });
  const [actorId, setActor] = useState(""), [propertyId, setProperty] = useState("");
  const log = useInfiniteQuery({
    queryKey: ["/api/team/activity", actorId, propertyId], staleTime: 0, initialPageParam: 0,
    queryFn: async ({ pageParam }) => (await apiRequest("GET", `/api/team/activity?${new URLSearchParams({ ...(pageParam ? { before: String(pageParam) } : {}), ...(actorId ? { actorId } : {}), ...(propertyId ? { propertyId } : {}) })}`)).json() as Promise<{ rows: Entry[]; more: boolean }>,
    getNextPageParam: (page) => (page.more ? page.rows[page.rows.length - 1].id : undefined),
  });
  const rows = log.data?.pages.flatMap((page) => page.rows) ?? [];
  return (
    <TeamPage title="Activity" subtitle="Who did what, and when" current="/team/activity">
      <div className="mb-5 grid gap-3 sm:max-w-xl sm:grid-cols-2">
        <Field id="who" label="Person"><select id="who" className={selectClass} value={actorId} onChange={(event) => setActor(event.target.value)}><option value="">Everyone</option>{user && <option value={user.id}>You</option>}{team.data?.members.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</select></Field>
        <Field id="where" label="Property"><select id="where" className={selectClass} value={propertyId} onChange={(event) => setProperty(event.target.value)}><option value="">All properties</option>{team.data?.properties.map((property) => <option key={property.id} value={property.id}>{property.name}</option>)}</select></Field>
      </div>
      <QueryState query={log} empty={!!log.data && !rows.length && "Nothing recorded yet."}>
        <Card><ul className="divide-y">{rows.map((row) => <li key={row.id} className="p-4 text-sm">
          <p><span className="font-medium">{row.actorId === user?.id ? "You" : row.actorName}</span>: {row.action}</p>
          {row.detail && <p className="break-words text-slate-700">{row.detail}</p>}
          <p className="text-xs text-slate-600">{showTime(row.createdAt)}{row.propertyName && ` · ${row.propertyName}`}</p></li>)}</ul></Card>
        {log.hasNextPage && <Button variant="outline" className="mt-4" disabled={log.isFetchingNextPage} onClick={() => log.fetchNextPage()}>{log.isFetchingNextPage ? "Loading…" : "Show older"}</Button>}
        <p className="mt-4 text-sm text-slate-600">Nobody can change or delete these entries, including you.</p>
      </QueryState>
    </TeamPage>
  );
}
