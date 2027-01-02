import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { QueryState, selectClass, useAsk, useFinanceAction } from "@/components/finance/shared";
import { TeamPage, reachOf, type Team } from "@/components/team/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/use-auth";
import { TEAM_ROLES } from "@shared/team";

function PropertyRow({ property, team }: { property: Team["properties"][number]; team: Team }) {
  const { user } = useAuth();
  const act = useFinanceAction({ success: "Saved" }), { ask, dialog } = useAsk();
  const has = team.members.filter((member) => reachOf(member).includes(property.id));
  const others = team.members.filter((member) => member.status === "active" && !reachOf(member).includes(property.id));
  const lead = team.leads.find((row) => row.propertyId === property.id)?.userId ?? "";
  // A portfolio manager is only sent officers and viewers, so someone senior may already be responsible.
  const unseen = lead && !has.some((member) => member.id === lead) ? lead : "";
  const assign = (userId: string, assigned: boolean) => act.mutate({ url: "/api/team/assignments", body: { userId, propertyId: property.id, assigned } });
  return (
    <li><Card><CardContent className="space-y-4 p-5">
      <h2 className="break-words font-semibold">{property.name}</h2>
      {has.length > 0 && <ul className="space-y-2 text-sm">{has.map((member) => <li key={member.id} className="flex items-center justify-between gap-3">
        <span className="min-w-0 break-words">{member.name} <span className="text-slate-600">{TEAM_ROLES[member.role]}{member.status === "suspended" && ", paused"}</span></span>
        {member.viaPortfolio.includes(property.id) ? <span className="shrink-0 text-xs text-slate-600">{team.portfolios.find((set) => member.portfolioIds.includes(set.id) && set.propertyIds.includes(property.id))?.name ?? "Through a portfolio"}</span>
          : <Button size="sm" variant="ghost" aria-label={`Remove ${member.name} from ${property.name}`} disabled={act.isPending} onClick={() => ask({ title: `Take ${member.name} off ${property.name}?`, body: "They will no longer see it, its tenants or its repairs.", confirm: "Remove", danger: true }, { url: "/api/team/assignments", body: { userId: member.id, propertyId: property.id, assigned: false }, said: `${member.name} removed` })}>Remove</Button>}</li>)}</ul>}
      {!has.length && !lead && <p className="text-sm text-slate-600">{team.owner ? "Only you look after this one." : "No officer yet."}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        {others.length > 0 && <select aria-label={`Add someone to ${property.name}`} className={selectClass} value="" disabled={act.isPending} onChange={(event) => event.target.value && assign(event.target.value, true)}>
          <option value="">Add someone…</option>{others.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</select>}
        {(has.length > 0 || lead) && <label className="flex items-center gap-2 text-sm"><span className="shrink-0">Responsible</span>
          <select className={selectClass} value={lead} disabled={act.isPending} onChange={(event) => act.mutate({ method: "PUT", url: `/api/team/properties/${property.id}/lead`, body: { userId: event.target.value || null } })}>
            <option value="">{team.owner ? "You" : "The company"}</option>
            {unseen && <option value={unseen}>{unseen === user?.id ? "You" : "Another manager"}</option>}
            {!team.owner && user && unseen !== user.id && <option value={user.id}>You</option>}
            {has.filter((member) => member.status === "active").map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</select></label>}
      </div>{dialog}
    </CardContent></Card></li>
  );
}

export function TeamProperties() {
  const query = useQuery<Team>({ queryKey: ["/api/team"] });
  const [search, setSearch] = useState("");
  const team = query.data;
  const shown = team?.properties.filter((property) => property.name.toLowerCase().includes(search.trim().toLowerCase())) ?? [];
  return (
    <TeamPage title="Who looks after what" subtitle="People on each property" current="/team/properties">
      <QueryState query={query} empty={!!team && !team.properties.length && "No properties yet."}>{team && <div className="space-y-5">
        <p className="text-sm text-slate-600">The responsible person gets the alerts for a property, and its landlord and tenants see their name. {team.owner ? "Until you choose someone, that's you." : "You can assign officers and viewers to your own properties."}</p>
        {team.properties.length > 8 && <Input type="search" aria-label="Find a property" placeholder="Find a property" value={search} onChange={(event) => setSearch(event.target.value)} />}
        <ul className="grid gap-4 md:grid-cols-2">{shown.map((property) => <PropertyRow key={property.id} property={property} team={team} />)}</ul>
        {!shown.length && <p className="text-sm text-slate-600">No property matches that.</p>}
      </div>}</QueryState>
    </TeamPage>
  );
}

export default TeamProperties;
