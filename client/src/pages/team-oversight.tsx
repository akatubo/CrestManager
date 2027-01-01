import { useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { QueryState, naira, selectClass } from "@/components/finance/shared";
import { Field } from "@/components/shortlets/shared";
import { TeamPage, type Team } from "@/components/team/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest } from "@/lib/queryClient";
import { TEAM_ROLES, type TeamRole } from "@shared/team";

type Load = { properties: number; overdueCount: number; overdueAmount: string; openRepairs: number; leasesEnding: number };
type Workload = { people: (Load & { id: string; name: string; role: TeamRole })[]; unassigned: Load };
type Entry = { id: number; actorId: string; actorName: string; action: string; detail: string | null; createdAt: string; propertyName: string | null };
const cell = "px-3 py-3 text-right whitespace-nowrap";

export function TeamWorkload() {
  const query = useQuery<Workload>({ queryKey: ["/api/team/workload"], staleTime: 0 });
  const data = query.data;
  const figures = (row: Load) => <><td className={cell}>{row.properties}</td><td className={cell}>{row.overdueCount ? <><span className="font-semibold">{naira(row.overdueAmount)}</span><span className="block text-xs text-slate-600">{row.overdueCount} late</span></> : "None"}</td><td className={cell}>{row.openRepairs}</td><td className={cell}>{row.leasesEnding}</td></>;
  return (
    <TeamPage title="Workload" subtitle="What each person is carrying" current="/team/workload">
      <QueryState query={query}>{data && <div className="space-y-4">
        <Card><CardContent className="overflow-x-auto p-0"><table className="w-full text-sm">
          <thead className="border-b bg-slate-50"><tr><th scope="col" className="px-3 py-2 text-left">Person</th><th scope="col" className={cell}>Properties</th><th scope="col" className={cell}>Overdue rent</th><th scope="col" className={cell}>Open repairs</th><th scope="col" className={cell}>Leases ending</th></tr></thead>
          <tbody className="divide-y">{data.people.map((row) => <tr key={row.id}><th scope="row" className="min-w-36 px-3 py-3 text-left font-medium"><Link href={`/team/people/${row.id}`} className="text-blue-700 underline">{row.name}</Link><span className="block text-xs font-normal text-slate-600">{TEAM_ROLES[row.role]}</span></th>{figures(row)}</tr>)}
            <tr className="bg-slate-50"><th scope="row" className="px-3 py-3 text-left font-medium">Not assigned to anyone</th>{figures(data.unassigned)}</tr></tbody>
        </table></CardContent></Card>
        <p className="text-sm text-slate-600">Leases ending covers the next 90 days and any already past their end date. A property shared by two people counts for both.</p>
      </div>}</QueryState>
    </TeamPage>
  );
}

const when = (at: string) => new Date(at).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" });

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
          <p className="text-xs text-slate-600">{when(row.createdAt)}{row.propertyName && ` · ${row.propertyName}`}</p></li>)}</ul></Card>
        {log.hasNextPage && <Button variant="outline" className="mt-4" disabled={log.isFetchingNextPage} onClick={() => log.fetchNextPage()}>{log.isFetchingNextPage ? "Loading…" : "Show older"}</Button>}
        <p className="mt-4 text-sm text-slate-600">Nobody can change or delete these entries, including you.</p>
      </QueryState>
    </TeamPage>
  );
}
