import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { ChevronRight, UserPlus } from "lucide-react";
import { QueryState, naira, selectClass, useFinanceAction } from "@/components/finance/shared";
import { Field, moneyInput } from "@/components/shortlets/shared";
import { TeamPage, countOf, reachOf, type Member, type Team } from "@/components/team/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { useAccess } from "@/hooks/use-auth";
import { ROLE_DEFAULTS, TEAM_ROLES, type TeamRole } from "@shared/team";
import { TeamProperties } from "./team-properties";

const ABOUT: Record<TeamRole, string> = {
  portfolio_manager: "Runs their properties day to day, confirms payments up to a limit, and can assign officers.",
  officer: "Does the daily work. Money they record waits to be checked.",
  viewer: "Can look but not change anything.",
};

type Added = { user: { id: string; name: string; email: string }; temporaryPassword: string; inviteEmailSent: boolean };

function AddPerson({ done }: { done: () => void }) {
  const [value, setValue] = useState({ name: "", email: "", role: "officer" as TeamRole, confirmLimit: "" });
  const [added, setAdded] = useState<Added | null>(null);
  const save = useFinanceAction({ success: "Person added", onSuccess: setAdded });
  if (added) return (
    <Card className="border-emerald-400"><CardContent className="space-y-3 p-5 text-sm" role="status">
      <h2 className="text-base font-semibold">{added.user.name} has been added</h2>
      <p>{added.inviteEmailSent ? `We emailed the sign-in details to ${added.user.email}.` : "The email could not be sent. Give them this temporary password yourself:"}</p>
      {!added.inviteEmailSent && <p className="select-all break-all rounded bg-slate-100 p-3 font-mono">{added.temporaryPassword}</p>}
      <p>They can't see anything until you choose their properties.</p>
      <div className="flex flex-wrap gap-2"><Button asChild><Link href={`/team/people/${added.user.id}`}>Choose their properties</Link></Button><Button variant="outline" onClick={done}>Later</Button></div>
    </CardContent></Card>
  );
  const limit = ROLE_DEFAULTS[value.role].permissions.confirm_money;
  return (
    <Card><CardContent className="p-5"><form className="space-y-4" onSubmit={(event) => { event.preventDefault(); save.mutate({ url: "/api/team/members", body: { ...value, confirmLimit: limit ? value.confirmLimit || "0" : "0" } }); }}>
      <h2 className="font-semibold">Add a person</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="name" label="Full name" required maxLength={200} value={value.name} onChange={(event) => setValue({ ...value, name: event.target.value })} />
        <Field id="email" label="Email" type="email" required value={value.email} onChange={(event) => setValue({ ...value, email: event.target.value })} hint="They sign in with this. It can't already have a CrestManager account." />
        <Field id="role" label="Role" hint={ABOUT[value.role]}><select id="role" className={selectClass} value={value.role} onChange={(event) => setValue({ ...value, role: event.target.value as TeamRole })}>
          {Object.entries(TEAM_ROLES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
        {limit && <Field id="limit" label="Can confirm payments up to (₦)" {...moneyInput} value={value.confirmLimit} onChange={(event) => setValue({ ...value, confirmLimit: event.target.value })} hint="Anything above this comes to you. Leave empty to check everything yourself." />}
      </div>
      <p className="text-sm text-slate-600">You can change exactly what they can do and see afterwards.</p>
      <div className="flex gap-2"><Button type="submit" disabled={save.isPending}>{save.isPending ? "Adding…" : "Add and invite"}</Button><Button type="button" variant="outline" onClick={done}>Cancel</Button></div>
    </form></CardContent></Card>
  );
}

function HandOver({ members, done }: { members: Member[]; done: () => void }) {
  const [from, setFrom] = useState(""), [to, setTo] = useState("");
  const save = useFinanceAction({ success: "Handed over", onSuccess: done });
  const giver = members.find((member) => member.id === from);
  const giving = members.filter((member) => reachOf(member).length > 0);
  return (
    <Card><CardContent className="p-5"><form className="space-y-4" onSubmit={(event) => { event.preventDefault(); save.mutate({ url: "/api/team/handover", body: { fromId: from, toId: to } }); }}>
      <div><h2 className="font-semibold">Hand over properties</h2><p className="text-sm text-slate-600">Moves everything one person looks after to another, for leave or when someone goes.</p></div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="from" label="From"><select id="from" required className={selectClass} value={from} onChange={(event) => setFrom(event.target.value)}><option value="">Choose…</option>{giving.map((member) => <option key={member.id} value={member.id}>{member.name} ({reachOf(member).length})</option>)}</select></Field>
        <Field id="to" label="To"><select id="to" required className={selectClass} value={to} onChange={(event) => setTo(event.target.value)}><option value="">Choose…</option>{members.filter((member) => member.status === "active" && member.id !== from).map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</select></Field>
      </div>
      {giver && <p className="text-sm">{giver.name} will no longer see {countOf(reachOf(giver).length, "property", "properties")}. What the other person can do doesn't change.</p>}
      <div className="flex gap-2"><Button type="submit" disabled={save.isPending || !from || !to || from === to}>{save.isPending ? "Moving…" : "Hand over"}</Button><Button type="button" variant="outline" onClick={done}>Cancel</Button></div>
    </form></CardContent></Card>
  );
}

function People() {
  const query = useQuery<Team>({ queryKey: ["/api/team"] });
  const [panel, setPanel] = useState<"add" | "hand" | null>(null);
  const settings = useFinanceAction({ success: "Saved" });
  const team = query.data, close = () => setPanel(null);
  return (
    <TeamPage title="Your team" subtitle="Staff, portfolios and permissions" current="/team">
      <QueryState query={query}>{team && <div className="space-y-5">
        {!panel && <div className="flex flex-wrap gap-2">
          <Button onClick={() => setPanel("add")}><UserPlus className="mr-2 h-4 w-4" />Add a person</Button>
          {team.members.length > 1 && <Button variant="outline" onClick={() => setPanel("hand")}>Hand over properties</Button>}
        </div>}
        {panel === "add" && <AddPerson done={close} />}
        {panel === "hand" && <HandOver members={team.members} done={close} />}
        {team.members.length ? <Card><ul className="divide-y">{team.members.map((member) => {
          const count = reachOf(member).length;
          return <li key={member.id}><Link href={`/team/people/${member.id}`} className="flex items-center gap-3 p-4 hover:bg-slate-50">
            <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><p className="break-words font-medium">{member.name}</p><p className="break-words text-sm text-slate-600">{member.email}</p>
              <p className={`text-sm ${count ? "text-slate-600" : "text-amber-800"}`}>{count ? countOf(count, "property", "properties") : "No properties yet, so they see nothing"}{member.permissions?.confirm_money && ` · confirms up to ${naira(member.confirmLimit!)}`}</p></div>
            <div className="flex shrink-0 gap-1"><Badge variant="outline">{TEAM_ROLES[member.role]}</Badge>{member.status === "suspended" && <Badge className="bg-red-100 text-red-900 hover:bg-red-100">Paused</Badge>}</div></div>
            <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" /></Link></li>;
        })}</ul></Card> : !panel && <Card><CardContent className="p-8 text-center text-sm text-slate-600">Nobody yet. Add portfolio managers or officers and choose which properties each one looks after.</CardContent></Card>}
        {team.members.length > 0 && <Card><CardContent className="flex items-center justify-between gap-4 p-5">
          <label htmlFor="copy"><span className="block font-medium">Copy me on alerts</span><span className="text-sm text-slate-600">Alerts go to the person responsible for the property. Turn this off to get only the ones nobody else is responsible for.</span></label>
          <Switch id="copy" checked={!!team.copyAlerts} disabled={settings.isPending} onCheckedChange={(copyAlerts) => settings.mutate({ method: "PATCH", url: "/api/team/settings", body: { copyAlerts } })} />
        </CardContent></Card>}
      </div>}</QueryState>
    </TeamPage>
  );
}

/** The owner manages people. A portfolio manager only decides who looks after their own properties. */
export default function TeamHome() {
  return useAccess().team ? <TeamProperties /> : <People />;
}
