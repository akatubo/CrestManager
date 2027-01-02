import { useState } from "react";
import { Link } from "wouter";
import { Plus, SearchX, UserRoundSearch } from "lucide-react";
import { Choices, Empty, LinkRow, Loaded, Page, PropertyFilter, SearchBox, Section, Status } from "@/components/app/ui";
import { Header } from "@/components/layout/header";
import { Button } from "@/components/ui/button";
import { rentText, showDate } from "@/lib/format";
import { applicantState, useApplicants, useProperties, type Applicant } from "@/lib/records";
import { TenantTabs } from "@/pages/tenants";
import { unitName } from "@shared/places";

type Show = "check" | "waiting" | "closed";
const groupOf = (row: Applicant): Show => row.status === "submitted" || (row.status === "rejected" && row.reviewRequestedAt) ? "check" : row.status === "invited" || row.status === "changes" ? "waiting" : "closed";
const detail = (row: Applicant) => row.status === "submitted" ? `sent ${showDate(row.submittedAt!)}` : groupOf(row) === "waiting" ? `link works until ${showDate(row.linkExpiresAt)}` : row.decidedAt ? showDate(row.decidedAt) : `invited ${showDate(row.createdAt)}`;

export default function Applicants() {
  const applicants = useApplicants(), properties = useProperties();
  const [search, setSearch] = useState(""), [property, setProperty] = useState(""), [chosen, setShow] = useState<Show | null>(null);
  const text = search.trim().toLowerCase();
  const all = (applicants.data ?? []).filter((row) => (!property || row.propertyId === property) && (!text || [row.name, row.email, row.unitNumber, row.propertyName].some((part) => part.toLowerCase().includes(text))));
  // Opens on whatever there is to do.
  const show = chosen ?? (["check", "waiting", "closed"] as const).find((id) => (applicants.data ?? []).some((row) => groupOf(row) === id)) ?? "check";
  const list = all.filter((row) => groupOf(row) === show);
  const add = <Button asChild><Link href="/add-tenant"><Plus aria-hidden />Add tenant</Link></Button>;
  return (
    <div className="app-container">
      <Header title="Tenants" subtitle="People applying for a unit" showBack action={add} />
      <Page>
        <TenantTabs here="applicants" />
        {!!applicants.data?.length && <div className="space-y-3"><div className="flex flex-wrap gap-3"><SearchBox label="Search name or unit" value={search} onChange={setSearch} /><PropertyFilter properties={properties.data ?? []} value={property} onChange={setProperty} /></div>
          <Choices label="Show" value={show} onChange={setShow} options={([["check", "For you to check"], ["waiting", "Waiting for them"], ["closed", "Finished"]] as const).map(([id, label]) => [id, label, all.filter((row) => groupOf(row) === id).length] as const)} /></div>}
        <Section flush><Loaded queries={[applicants]} what="applicants" rows={4}>{list.length ? <ul className="divide-y">{list.map((row) => { const state = applicantState(row); return (
          <li key={row.id}><LinkRow href={`/applicants/${row.id}`}><div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
            <div className="min-w-0 flex-1 basis-52"><p className="break-words font-semibold">{row.name}</p><p className="break-words text-sm text-muted-foreground">{row.propertyName}, {unitName(row.unitNumber)} · <span className="tabular-nums">{rentText(row.rentAmount, row.rentFrequency)}</span> · {detail(row)}</p></div>
            <Status tone={state.tone}>{state.label}</Status></div></LinkRow></li>); })}</ul>
          : text || property ? <Empty icon={SearchX} title="No applicants match" action={<Button variant="outline" onClick={() => { setSearch(""); setProperty(""); }}>Clear search and filters</Button>} />
          : applicants.data?.length ? <Empty title="Nobody here right now">Choose another group above.</Empty>
          : <Empty icon={UserRoundSearch} title="No applicants yet" action={<Button asChild variant="outline"><Link href="/add-tenant">Invite someone</Link></Button>}>Invite someone to a unit, check their ID and work, then approve them. Unsuccessful applications are deleted after 90 days.</Empty>}</Loaded></Section>
      </Page>
    </div>
  );
}
