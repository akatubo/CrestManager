import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Building2, Hotel, House, KeyRound, List, Map, Plus, SearchX, type LucideIcon } from "lucide-react";
import { Empty, Loaded, Page, SearchBox, Section, Status, selectClass } from "@/components/app/ui";
import { SimpleMap } from "@/components/maps/simple-map";
import { Header } from "@/components/layout/header";
import { Button } from "@/components/ui/button";
import { useAccess, useAuth } from "@/hooks/use-auth";
import { opens } from "@/lib/access";
import { count, money } from "@/lib/format";
import { isOpenRepair, rentState, stillOwed, total, useProperties, useRent, useRepairs } from "@/lib/records";
import type { FinancialSummary, Property } from "@shared/schema";

export const PROPERTY_KIND: Record<string, { label: string; icon: LucideIcon }> = { tenancy_house: { label: "Long-term lets", icon: House }, shortlet_apartment: { label: "Shortlets", icon: KeyRound }, hotel: { label: "Hotel", icon: Hotel } };
export const kindOf = (property: Property) => PROPERTY_KIND[property.propertyType] ?? { label: "Property", icon: Building2 };

export default function Properties() {
  const { user } = useAuth();
  const access = useAccess(), { team } = access, seesRent = opens(access, "/rent-schedule"), seesRepairs = opens(access, "/maintenance"), seesOccupancy = access.sees("occupancy");
  const canAdd = !team && (user?.role === "property_manager" || user?.role === "landlord");
  const properties = useProperties(), rent = useRent(), repairs = useRepairs(), summary = useQuery<FinancialSummary>({ queryKey: ["/api/financial-summary"], enabled: access.sees("rent", "income", "occupancy") });
  const [search, setSearch] = useState(""), [region, setRegion] = useState(""), [kind, setKind] = useState(""), [map, setMap] = useState(false);
  const all = properties.data ?? [], text = search.trim().toLowerCase();
  const list = all.filter((row) => (!text || `${row.name} ${row.address}`.toLowerCase().includes(text)) && (!region || row.region === region) && (!kind || row.propertyType === kind));
  const regions = Array.from(new Set(all.map((row) => row.region))).sort(), kinds = Array.from(new Set(all.map((row) => row.propertyType)));
  const clear = () => { setSearch(""); setRegion(""); setKind(""); };
  return (
    <div className="app-container">
      <Header title="Properties" subtitle={properties.data && count(all.length, "property", "properties")} showBack action={canAdd && <Button asChild><Link href="/add-property"><Plus aria-hidden />Add property</Link></Button>} />
      <Page>
        <div className="flex flex-wrap gap-3">
          <SearchBox label="Search name or address" value={search} onChange={setSearch} />
          {kinds.length > 1 && <select aria-label="Kind of property" className={`${selectClass} flex-1 basis-24 sm:!w-48 sm:flex-none`} value={kind} onChange={(event) => setKind(event.target.value)}><option value="">Every kind</option>{kinds.map((id) => <option key={id} value={id}>{PROPERTY_KIND[id]?.label ?? id}</option>)}</select>}
          {regions.length > 1 && <select aria-label="Region" className={`${selectClass} flex-1 basis-24 sm:!w-44 sm:flex-none`} value={region} onChange={(event) => setRegion(event.target.value)}><option value="">All regions</option>{regions.map((name) => <option key={name}>{name}</option>)}</select>}
          <Button variant="outline" aria-pressed={map} onClick={() => setMap(!map)}>{map ? <List aria-hidden /> : <Map aria-hidden />}{map ? "List" : "Map"}</Button>
        </div>
        {map && list.length > 0 ? <SimpleMap properties={list} height="500px" onPropertySelect={() => undefined} /> : <Section flush><Loaded queries={[properties]} what="properties" rows={5}>{list.length ? <ul className="divide-y">{list.map((row) => {
          const { icon: Icon, label } = kindOf(row), figures = summary.data?.properties.find((item) => item.propertyId === row.id), units = figures?.totalUnits ?? 0;
          const overdue = total((rent.data ?? []).filter((item) => item.propertyId === row.id && rentState(item).id === "overdue"), stillOwed);
          const open = (repairs.data ?? []).filter((item) => item.propertyId === row.id && isOpenRepair(item)), urgent = open.some((item) => item.priority === "high");
          const lets = (rent.data ?? []).some((item) => item.propertyId === row.id);
          return <li key={row.id}><Link href={`/properties/${row.id}`} className="grid gap-x-6 gap-y-2.5 px-4 py-3.5 transition-colors hover:bg-slate-50 focus-visible:-outline-offset-2 active:bg-slate-100 md:grid-cols-[minmax(0,1fr)_130px_170px_130px] md:items-center">
            <div className="flex min-w-0 items-center gap-3">{row.photoUrls?.[0] ? <img src={row.photoUrls[0]} alt="" loading="lazy" decoding="async" className="h-12 w-12 shrink-0 rounded-lg object-cover" /> : <span className="grid h-12 w-12 shrink-0 place-items-center rounded-lg bg-brand-100 text-brand-700"><Icon className="h-5 w-5" aria-hidden /></span>}
              <div className="min-w-0"><p className="break-words font-semibold">{row.name}</p><p className="break-words text-sm text-muted-foreground">{row.address} · {label}</p>{row.status !== "active" && <Status tone={row.status === "inactive" ? "quiet" : "due"} className="mt-1">{row.status === "inactive" ? "Not active" : "Under maintenance"}</Status>}</div></div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pl-[60px] text-sm md:contents">
              <span className="tabular-nums md:text-right">{seesOccupancy && units > 0 ? `${figures!.occupiedUnits} of ${units} let` : seesOccupancy && summary.data && row.propertyType !== "hotel" ? "No units yet" : ""}</span>
              <span className="md:text-right">{seesRent && rent.data && (overdue ? <Status tone="bad"><span className="tabular-nums">{money(overdue)} overdue</span></Status> : lets && <Status tone="good">Rent up to date</Status>)}</span>
              <span className="md:text-right">{seesRepairs && open.length > 0 && <Status tone={urgent ? "bad" : "due"}>{count(open.length, "repair")}</Status>}</span>
            </div></Link></li>;
        })}</ul> : all.length ? <Empty icon={SearchX} title="No properties match" action={<Button variant="outline" onClick={clear}>Clear search and filters</Button>} />
          : <Empty icon={Building2} title="No properties yet" action={canAdd && <Button asChild variant="outline"><Link href="/add-property">Add your first property</Link></Button>}>{team ? `${team.companyName} hasn't given you any properties yet.` : "Add a property, then its units and tenants."}</Empty>}</Loaded></Section>}
      </Page>
    </div>
  );
}
