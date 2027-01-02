import { useState } from "react";
import { Link } from "wouter";
import { Plus, SearchX, Users } from "lucide-react";
import { Choices, Empty, LinkRow, Loaded, Page, PropertyFilter, SearchBox, PageTabs, Section, Status, type Tone } from "@/components/app/ui";
import { Header } from "@/components/layout/header";
import { Button } from "@/components/ui/button";
import { useAccess, useAuth } from "@/hooks/use-auth";
import { opens } from "@/lib/access";
import { count, money, rentText, showDate } from "@/lib/format";
import { rentState, stillOwed, total, useApplicants, useProperties, useRent, useTenants, type RentRow, type TenantRow } from "@/lib/records";
import { unitName } from "@shared/places";

type State = "owing" | "pending" | "clear" | "none";
/** Where a tenant stands across all their rents. */
export function standing(tenant: TenantRow, rents: RentRow[]): { id: State; label: string; tone: Tone; owed: number } {
  const mine = rents.filter((row) => row.tenantId === tenant.id && (!tenant.unitId || row.unitId === tenant.unitId)), overdue = mine.filter((row) => rentState(row).id === "overdue");
  const owed = total(overdue, stillOwed);
  if (owed > 0) return { id: "owing", label: "Overdue", tone: "bad", owed };
  if (mine.some((row) => Number(row.pending) > 0)) return { id: "pending", label: "Payment to check", tone: "due", owed };
  if (!mine.length || !tenant.unitId) return { id: "none", label: tenant.unitId ? "No rent set" : "No unit", tone: "quiet", owed };
  return { id: "clear", label: "Up to date", tone: "good", owed };
}

/** Companies check people for the homes they manage. A landlord does only for homes nobody manages. */
export function useCanInvite() {
  const { user } = useAuth(), access = useAccess(), properties = useProperties();
  return access.can("leases") && (user?.role === "property_manager" || !!properties.data?.some((row) => !row.managerId));
}
export function TenantTabs({ here }: { here: "tenants" | "applicants" }) {
  const show = useCanInvite(), waiting = useApplicants().data?.filter((row) => row.status === "submitted").length;
  return show ? <PageTabs label="Tenants" tabs={[{ href: "/tenants", label: "Tenants", here: here === "tenants" }, { href: "/applicants", label: "Applicants", here: here === "applicants", number: waiting }]} /> : null;
}

export default function Tenants() {
  const access = useAccess(), seesRent = opens(access, "/rent-schedule");
  const tenants = useTenants(), rent = useRent(), properties = useProperties(), canAdd = useCanInvite();
  const [search, setSearch] = useState(""), [property, setProperty] = useState(""), [show, setShow] = useState<"all" | State>("all");
  const text = search.trim().toLowerCase(), digits = text.replace(/\D/g, "").replace(/^(234|0)/, "");
  const all = (tenants.data ?? []).map((tenant) => ({ tenant, state: standing(tenant, rent.data ?? []) }))
    .filter(({ tenant }) => (!property || tenant.propertyId === property) && (!text || [tenant.name, tenant.email, tenant.unitNumber, tenant.propertyName].some((part) => part?.toLowerCase().includes(text)) || (digits.length > 3 && tenant.phone?.replace(/\D/g, "").includes(digits))));
  const list = all.filter(({ state }) => show === "all" || state.id === show).sort((a, b) => b.state.owed - a.state.owed || a.tenant.name.localeCompare(b.tenant.name));
  const filtered = !!(text || property || show !== "all");
  const clear = () => { setSearch(""); setProperty(""); setShow("all"); };
  return (
    <div className="app-container">
      <Header title="Tenants" subtitle={tenants.data && count(new Set(tenants.data.map((row) => row.id)).size, "tenant")} showBack action={canAdd && <Button asChild><Link href="/add-tenant" data-testid="button-add-tenant"><Plus aria-hidden />Add tenant</Link></Button>} />
      <Page>
        <TenantTabs here="tenants" />
        <div className="space-y-3"><div className="flex flex-wrap gap-3"><SearchBox label="Search name, phone or unit" value={search} onChange={setSearch} /><PropertyFilter properties={properties.data ?? []} value={property} onChange={setProperty} /></div>
          {seesRent && <Choices label="Payment status" value={show} onChange={setShow} options={([["all", "All"], ["owing", "Overdue"], ["pending", "To check"], ["clear", "Up to date"], ["none", "No rent or unit"]] as const).map(([id, label]) => [id, label, tenants.data && rent.data ? all.filter(({ state }) => id === "all" || state.id === id).length : undefined] as const)} />}</div>
        <Section flush><Loaded queries={seesRent ? [tenants, rent] : [tenants]} what="tenants" rows={6}>{list.length ? <ul className="divide-y">{list.map(({ tenant, state }) => (
          <li key={tenant.unitId ?? tenant.id}><LinkRow href={`/tenants/${tenant.id}`}><div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
            <div className="min-w-0 flex-1 basis-52"><p className="break-words font-semibold">{tenant.name}</p><p className="break-words text-sm text-muted-foreground">{tenant.unitId ? <>{tenant.propertyName}, {unitName(tenant.unitNumber)}{tenant.rentAmount && <> · <span className="tabular-nums">{rentText(tenant.rentAmount, tenant.rentFrequency)}</span></>}{tenant.leaseEnd && ` · lease ends ${showDate(tenant.leaseEnd)}`}</> : "No unit yet"}</p></div>
            {seesRent ? <div className="flex items-center gap-3">{state.owed > 0 && <span className="font-semibold tabular-nums">{money(state.owed)}</span>}<Status tone={state.tone}>{state.label}</Status></div> : !tenant.unitId && <Status tone="quiet">No unit</Status>}
          </div></LinkRow></li>))}</ul>
          : filtered ? <Empty icon={SearchX} title="No tenants match" action={<Button variant="outline" onClick={clear}>Clear search and filters</Button>} />
          : <Empty icon={Users} title="No tenants yet" action={canAdd && <Button asChild variant="outline"><Link href="/add-tenant">Add a tenant</Link></Button>}>{canAdd ? "Invite someone to a unit. Once you've checked and approved them, their rent and lease are tracked from here." : "Tenants show here once they have a unit."}</Empty>}</Loaded></Section>
      </Page>
    </div>
  );
}
