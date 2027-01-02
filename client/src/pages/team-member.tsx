import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "wouter";
import { QueryState, selectClass, useFinanceAction } from "@/components/finance/shared";
import { Field, moneyInput } from "@/components/shortlets/shared";
import { TeamPage, Ticks, countOf, reachOf, type Member, type Team } from "@/components/team/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { PERMISSIONS, PERMISSION_KEYS, REPORTS, REPORT_KEYS, REPORT_LEVELS, ROLE_DEFAULTS, TEAM_ROLES, type ReportLevel, type TeamRole } from "@shared/team";

function Reach({ member, team }: { member: Member; team: Team }) {
  const [portfolioIds, setPortfolios] = useState(member.portfolioIds), [propertyIds, setProperties] = useState(member.propertyIds);
  const save = useFinanceAction({ success: "Properties saved" });
  const through = (id: string) => team.portfolios.find((set) => portfolioIds.includes(set.id) && set.propertyIds.includes(id))?.name;
  const total = new Set([...propertyIds, ...team.portfolios.filter((set) => portfolioIds.includes(set.id)).flatMap((set) => set.propertyIds)]).size;
  return (
    <Card><CardContent className="p-5"><form className="space-y-4" onSubmit={(event) => { event.preventDefault(); save.mutate({ method: "PUT", url: `/api/team/members/${member.id}/assignments`, body: { portfolioIds, propertyIds } }); }}>
      <div><h2 className="font-semibold">What they look after</h2><p className="text-sm text-slate-600">They see these properties and nothing else.</p></div>
      <Ticks legend="Portfolios" items={team.portfolios.map((set) => ({ id: set.id, name: `${set.name} (${set.propertyIds.length})` }))} chosen={portfolioIds} change={setPortfolios} empty="No portfolios yet. You can still choose single properties." />
      <Ticks legend="Single properties" items={team.properties} chosen={propertyIds} change={setProperties} empty="You have no properties yet." note={(id) => { const name = through(id); return name && `Included in ${name}`; }} />
      <div className="flex flex-wrap items-center gap-3"><Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save properties"}</Button><span className="text-sm text-slate-600">{countOf(total, "property", "properties")} in total</span></div>
    </form></CardContent></Card>
  );
}

function Permissions({ member }: { member: Member }) {
  const [value, setValue] = useState({ role: member.role, permissions: member.permissions!, reports: member.reports!, confirmLimit: member.confirmLimit! });
  const save = useFinanceAction({ success: "Permissions saved" });
  const reset = value.role !== member.role;
  return (
    <Card><CardContent className="p-5"><form className="space-y-6" onSubmit={(event) => { event.preventDefault(); save.mutate({ method: "PATCH", url: `/api/team/members/${member.id}`, body: { ...value, confirmLimit: value.confirmLimit || "0" } }); }}>
      <div className="max-w-sm"><Field id="role" label="Role" hint={reset ? "The choices below now show where this role starts. Change any of them, then save." : "Choosing another role resets the choices below."}>
        <select id="role" className={selectClass} value={value.role} onChange={(event) => { const role = event.target.value as TeamRole; setValue({ ...value, role, ...(role === member.role ? { permissions: member.permissions!, reports: member.reports! } : ROLE_DEFAULTS[role]) }); }}>
          {Object.entries(TEAM_ROLES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field></div>
      <fieldset><legend className="font-semibold">What they can do</legend>
        <p className="mb-2 text-sm text-slate-600">Everyone can see the units and tenants on their properties.</p>
        <div className="grid gap-x-4 sm:grid-cols-2">{PERMISSION_KEYS.map((key) => <label key={key} className="flex cursor-pointer items-start gap-3 rounded p-2 text-sm hover:bg-slate-50">
          <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0" checked={value.permissions[key]} onChange={(event) => setValue({ ...value, permissions: { ...value.permissions, [key]: event.target.checked } })} />{PERMISSIONS[key]}</label>)}</div>
        {value.permissions.confirm_money && <div className="mt-3 max-w-sm"><Field id="limit" label="Limit for one payment (₦)" {...moneyInput} value={value.confirmLimit} onChange={(event) => setValue({ ...value, confirmLimit: event.target.value })} hint="Above this, it comes to you. Their own entries above it wait for you too." /></div>}
      </fieldset>
      <fieldset><legend className="mb-2 font-semibold">Reports</legend>
        <div className="grid gap-3 sm:grid-cols-2">{REPORT_KEYS.map((key) => <div key={key} className="grid items-center gap-1 text-sm sm:grid-cols-2 sm:gap-3">
          <label htmlFor={`report-${key}`}>{REPORTS[key]}</label>
          <select id={`report-${key}`} className={selectClass} value={value.reports[key]} onChange={(event) => setValue({ ...value, reports: { ...value.reports, [key]: event.target.value as ReportLevel } })}>
            {Object.entries(REPORT_LEVELS).map(([level, label]) => <option key={level} value={level}>{label}</option>)}</select></div>)}</div>
        <p className="mt-3 text-sm text-slate-600">Totals only ever count their own properties. They see what a landlord is owed only if they also see fees and look after all of that landlord's properties, because the balance would give your fees away.</p>
      </fieldset>
      <p className="text-sm text-slate-600">Management terms, settling up with landlords, identity checks, adding properties and the team itself always stay with you.</p>
      <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save permissions"}</Button>
    </form></CardContent></Card>
  );
}

function Access({ member }: { member: Member }) {
  const [asking, setAsking] = useState(false);
  const save = useFinanceAction({ success: "Saved", onSuccess: () => setAsking(false) });
  const set = (status: Member["status"]) => save.mutate({ method: "PATCH", url: `/api/team/members/${member.id}`, body: { status } });
  const paused = member.status === "suspended";
  return (
    <Card><CardContent className="space-y-3 p-5 text-sm">
      <h2 className="text-base font-semibold">Access</h2>
      {paused ? <><p>{member.name} can't sign in. Their history and properties are kept.</p><Button size="sm" disabled={save.isPending} onClick={() => set("active")}>Let them back in</Button></>
        : asking ? <div className="space-y-3 rounded-lg border border-amber-400 bg-amber-50 p-3 text-amber-950"><p>{member.name} will be signed out everywhere now and can't sign in until you let them back in. Alerts for {reachOf(member).length ? "their properties" : "properties"} come to you.</p>
          <div className="flex gap-2"><Button size="sm" variant="destructive" disabled={save.isPending} onClick={() => set("suspended")}>Pause access</Button><Button size="sm" variant="outline" onClick={() => setAsking(false)}>Cancel</Button></div></div>
          : <><p>Pause someone who is away or has left. Nothing they did is lost.</p><Button size="sm" variant="outline" onClick={() => setAsking(true)}>Pause access</Button></>}
    </CardContent></Card>
  );
}

export default function TeamMemberPage() {
  const { id } = useParams();
  const query = useQuery<Team>({ queryKey: ["/api/team"], staleTime: 0 });
  const member = query.data?.members.find((person) => person.id === id);
  return (
    <TeamPage title={member?.name ?? "Team member"} subtitle="Properties and permissions" current="/team">
      <QueryState query={query} empty={!!query.data && !member && "This person isn't on your team."}>{query.data && member && <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2"><h1 className="min-w-0 break-words text-xl font-bold">{member.name}</h1><Badge variant="outline">{TEAM_ROLES[member.role]}</Badge>{member.status === "suspended" && <Badge className="bg-red-100 text-red-900 hover:bg-red-100">Paused</Badge>}<p className="w-full break-words text-sm text-slate-600">{member.email}</p></div>
        {/* Start again from what was saved, so a form never holds an older answer. */}
        <Reach key={`reach ${[...member.portfolioIds, ...member.propertyIds].sort()}`} member={member} team={query.data} />
        <Permissions key={`can ${JSON.stringify([member.role, member.permissions, member.reports, member.confirmLimit])}`} member={member} />
        <Access member={member} />
      </div>}</QueryState>
    </TeamPage>
  );
}
