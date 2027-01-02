import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink, FileWarning, ShieldCheck, UserRound, Wrench } from "lucide-react";
import { Empty, Loaded, Page, Section, Status } from "@/components/app/ui";
import { useAsk } from "@/components/finance/shared";
import { Header } from "@/components/layout/header";
import { Button } from "@/components/ui/button";
import { showDate } from "@/lib/format";
import type { User } from "@shared/schema";

function Document({ person }: { person: User }) {
  const [failed, setFailed] = useState(false), url = `/api/kyc/${person.id}/document`;
  return (
    <a href={url} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border bg-slate-50 hover:border-slate-400">
      {failed ? <span className="flex min-h-24 items-center justify-center gap-2 p-4 text-sm text-slate-600"><FileWarning className="h-5 w-5 shrink-0" aria-hidden />The picture didn't load here.</span>
        : <img src={url} alt={`ID sent by ${person.name}`} loading="lazy" onError={() => setFailed(true)} className="h-56 w-full object-contain" />}
      <span className="flex min-h-11 items-center justify-center gap-1.5 border-t bg-card text-sm font-semibold text-primary">Open full size<ExternalLink className="h-4 w-4" aria-hidden /><span className="sr-only">(opens in a new tab)</span></span>
    </a>
  );
}

export default function KycReview() {
  const waiting = useQuery<{ tenants: User[]; staff: User[] }>({ queryKey: ["/api/kyc/pending"] });
  const { ask, dialog } = useAsk();
  const people = [...(waiting.data?.tenants ?? []).map((person) => ({ person, as: "Tenant" })), ...(waiting.data?.staff ?? []).map((person) => ({ person, as: "Repairs" }))];
  const decide = (person: User, as: string, approve: boolean) => ask({
    title: approve ? "Accept this ID?" : "Turn down this ID?",
    body: approve ? `${person.name} will be able to use their account in full.` : `${person.name} will be told why and can send another document.`,
    facts: [["Name", person.name], ["Email", person.email], ["Account", as]],
    confirm: approve ? "Accept ID" : "Turn down", danger: !approve,
    ...(approve ? {} : { reason: { label: "What was wrong with it?", hint: "They will see this.", optional: true } }),
  }, { url: `/api/kyc/${person.id}/review`, body: (reason?: string) => ({ approve, reason }), said: approve ? `${person.name}'s ID was accepted` : `${person.name}'s ID was turned down` });
  return (
    <div className="app-container">
      <Header title="ID checks" subtitle={waiting.data && people.length ? `${people.length} waiting` : undefined} showBack />
      <Page className="max-w-4xl">
        <Section flush><Loaded queries={[waiting]} what="the ID checks">{people.length ? <ul className="divide-y">{people.map(({ person, as }) => (
          <li key={person.id} className="grid gap-4 p-4 md:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-3">
              <div><div className="flex flex-wrap items-center gap-2"><h2 className="break-words text-base font-semibold">{person.name}</h2><Status tone="quiet" icon={as === "Tenant" ? UserRound : Wrench}>{as}</Status></div>
                <p className="break-words text-sm text-muted-foreground">{person.email}</p>{person.kycSubmittedAt && <p className="text-sm text-muted-foreground">Sent {showDate(person.kycSubmittedAt)}</p>}</div>
              <p className="text-sm">Check that the name matches and the document is clear and in date.</p>
              <div className="mt-auto flex flex-wrap gap-2"><Button onClick={() => decide(person, as, true)} aria-label={`Accept ${person.name}'s ID`}>Accept</Button><Button variant="outline" onClick={() => decide(person, as, false)} aria-label={`Turn down ${person.name}'s ID`}>Turn down</Button></div>
            </div>
            <Document person={person} />
          </li>))}</ul> : <Empty icon={ShieldCheck} title="No IDs to check">When a tenant or repair worker sends their ID, it will wait here for you.</Empty>}</Loaded></Section>
      </Page>
      {dialog}
    </div>
  );
}
