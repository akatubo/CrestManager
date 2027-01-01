import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { UserPlus } from "lucide-react";
import { QueryState, naira, selectClass, useAsk, useFinanceAction } from "@/components/finance/shared";
import { Field, moneyInput } from "@/components/shortlets/shared";
import { TeamPage, countOf, reachOf, type Member, type Team } from "@/components/team/shared";
import { NewAccount } from "@/components/app/new-account";
import { Empty, LinkRow, Section, Status } from "@/components/app/ui";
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
    <NewAccount title={`${added.user.name} has been added`} name={added.user.name} email={added.user.email} emailed={added.inviteEmailSent} password={added.temporaryPassword}
      actions={<><Button asChild><Link href={`/team/people/${added.user.id}`}>Choose their properties</Link></Button><Button variant="outline" onClick={done}>Later</Button></>}>
      <p className="text-sm">They can't see anything until you choose their properties.</p>
    </NewAccount>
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
  const { ask, dialog } = useAsk(done);
  const giver = members.find((member) => member.id === from);
  const giving = members.filter((member) => reachOf(member).length > 0);
  return (
    <Card><CardContent className="p-5"><form className="space-y-4" onSubmit={(event) => { event.preventDefault(); ask({ title: `Hand over ${giver!.name}'s properties?`, body: `${giver!.name} will no longer see them.`, confirm: "Hand over", facts: [["From", giver!.name], ["To", members.find((member) => member.id === to)!.name], ["Properties", String(reachOf(giver!).length)]] }, { url: "/api/team/handover", body: { fromId: from, toId: to }, said: "Handed over" }); }}>
      <div><h2 className="font-semibold">Hand over properties</h2><p className="text-sm text-slate-600">Moves everything one person looks after to another, for leave or when someone goes.</p></div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="from" label="From"><select id="from" required className={selectClass} value={from} onChange={(event) => setFrom(event.target.value)}><option value="">Choose…</option>{giving.map((member) => <option key={member.id} value={member.id}>{member.name} ({reachOf(member).length})</option>)}</select></Field>
        <Field id="to" label="To"><select id="to" required className={selectClass} value={to} onChange={(event) => setTo(event.target.value)}><option value="">Choose…</option>{members.filter((member) => member.status === "active" && member.id !== from).map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</select></Field>
      </div>
      {giver && <p className="text-sm">{giver.name} will no longer see {countOf(reachOf(giver).length, "property", "properties")}. What the other person can do doesn't change.</p>}
      <div className="flex gap-2"><Button type="submit" disabled={!from || !to || from === to}>Hand over</Button><Button type="button" variant="outline" onClick={done}>Cancel</Button></div>{dialog}
    </form></CardContent></Card>
  );
}

function People() {
  const query = useQuery<Team>({ queryKey: ["/api/team"] });
  const [panel, setPanel] = useState<"add" | "hand" | null>(null);
  const settings = useFinanceAction({ success: "Saved" });
  const team = query.data, close = () => setPanel(null);
  return (
    <TeamPage title="Your team" subtitle="Staff, portfolios and permissions" current="/team" action={team && !panel && <Button onClick={() => setPanel("add")}><UserPlus aria-hidden />Add a person</Button>}>
      <QueryState query={query}>{team && <div className="space-y-5">
        {panel === "add" && <AddPerson done={close} />}
        {panel === "hand" && <HandOver members={team.members} done={close} />}
        {team.members.length ? <Section flush title="People" action={!panel && team.members.length > 1 && <Button size="sm" variant="ghost" onClick={() => setPanel("hand")}>Hand over properties</Button>}><ul className="divide-y">{team.members.map((member) => {
          const count = reachOf(member).length;
          return <li key={member.id}><LinkRow href={`/team/people/${member.id}`}><div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0"><p className="break-words font-semibold">{member.name}</p><p className="break-words text-sm text-muted-foreground">{TEAM_ROLES[member.role]} · {member.email}</p>
              <p className={`text-sm ${count ? "text-muted-foreground" : "text-amber-700"}`}>{count ? countOf(count, "property", "properties") : "No properties yet, so they see nothing"}{member.permissions?.confirm_money && ` · confirms up to ${naira(member.confirmLimit!)}`}</p></div>
            {member.status === "suspended" && <Status tone="quiet">Paused</Status>}</div></LinkRow></li>;
        })}</ul></Section> : !panel && <Section flush><Empty icon={UserPlus} title="Nobody on your team yet">Add portfolio managers or officers, and choose which properties each one looks after.</Empty></Section>}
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
