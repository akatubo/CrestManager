import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { QueryState, useAsk, useFinanceAction } from "@/components/finance/shared";
import { Field } from "@/components/shortlets/shared";
import { TeamPage, Ticks, countOf, type Portfolio, type Team } from "@/components/team/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

function Form({ portfolio, team, done }: { portfolio?: Portfolio; team: Team; done: () => void }) {
  const [name, setName] = useState(portfolio?.name ?? ""), [propertyIds, setProperties] = useState(portfolio?.propertyIds ?? []);
  const save = useFinanceAction({ success: "Portfolio saved", onSuccess: done });
  const remove = useAsk(done);
  const url = `/api/team/portfolios${portfolio ? `/${portfolio.id}` : ""}`;
  const holders = team.members.filter((member) => portfolio && member.portfolioIds.includes(portfolio.id));
  return (
    <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); save.mutate({ method: portfolio ? "PUT" : "POST", url, body: { name, propertyIds } }); }}>
      <div className="max-w-md"><Field id="portfolio-name" label="Portfolio name" required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} placeholder="Lekki homes" /></div>
      <Ticks legend="Properties in it" items={team.properties} chosen={propertyIds} change={setProperties} empty="You have no properties yet." />
      {holders.length > 0 && <p className="text-sm text-slate-600">Changes apply straight away to {holders.map((member) => member.name).join(", ")}.</p>}
      <div className="flex flex-wrap gap-2"><Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save portfolio"}</Button><Button type="button" variant="outline" onClick={done}>Cancel</Button>
        {portfolio && <Button type="button" variant="ghost" className="text-destructive" onClick={() => remove.ask({ title: `Delete ${portfolio.name}?`, body: `The properties themselves stay.${holders.length ? ` ${holders.map((member) => member.name).join(", ")} will lose any property they only have through this portfolio.` : ""}`, confirm: "Delete portfolio", danger: true, facts: [["Portfolio", portfolio.name], ["Properties in it", String(portfolio.propertyIds.length)]] }, { method: "DELETE", url, said: "Portfolio deleted" })}>Delete</Button>}</div>{remove.dialog}
    </form>
  );
}

export default function TeamPortfolios() {
  const query = useQuery<Team>({ queryKey: ["/api/team"] });
  const [open, setOpen] = useState<string | null>(null);
  const team = query.data, close = () => setOpen(null);
  return (
    <TeamPage title="Portfolios" subtitle="Sets of properties you can assign together" current="/team/portfolios" action={team && open !== "new" && <Button onClick={() => setOpen("new")}><Plus aria-hidden />New portfolio</Button>}>
      <QueryState query={query}>{team && <div className="space-y-5">
        {open === "new" && <Card><CardContent className="p-5"><Form team={team} done={close} /></CardContent></Card>}
        {team.portfolios.map((portfolio) => {
          const people = team.members.filter((member) => member.portfolioIds.includes(portfolio.id));
          return <Card key={portfolio.id}><CardContent className="p-5">{open === portfolio.id ? <Form portfolio={portfolio} team={team} done={close} /> : <div className="flex items-start justify-between gap-3">
            <div className="min-w-0"><h2 className="break-words font-semibold">{portfolio.name}</h2><p className="text-sm text-slate-600">{countOf(portfolio.propertyIds.length, "property", "properties")}</p>
              <p className="break-words text-sm text-slate-600">{people.length ? `Looked after by ${people.map((member) => member.name).join(", ")}` : "Not assigned to anyone"}</p></div>
            <Button size="sm" variant="outline" aria-label={`Edit ${portfolio.name}`} onClick={() => setOpen(portfolio.id)}>Edit</Button></div>}</CardContent></Card>;
        })}
        {!team.portfolios.length && open !== "new" && <Card><CardContent className="p-8 text-center text-sm text-slate-600">No portfolios yet. Group properties by area, landlord or type, then give the whole set to someone.</CardContent></Card>}
      </div>}</QueryState>
    </TeamPage>
  );
}
