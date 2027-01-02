import { MapPin } from "lucide-react";
import { Empty, Loaded, Page, Section, Status } from "@/components/app/ui";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { Header } from "@/components/layout/header";
import { Directions } from "@/components/maintenance/maintenance-card";
import { count } from "@/lib/format";
import { byUrgency, isOpenRepair, PRIORITY, REPAIR_STATUS, useJobs, type Job } from "@/lib/records";
import { unitName } from "@shared/places";

/** Where the work is: each property with jobs to do, the one with the most urgent job first. */
export default function Places() {
  const jobs = useJobs(), places = new Map<string, Job[]>();
  for (const row of (jobs.data ?? []).filter(isOpenRepair).sort(byUrgency)) places.set(row.propertyId, [...(places.get(row.propertyId) ?? []), row]);
  return (
    <div className="app-container">
      <Header title="Places" subtitle={jobs.data && (places.size ? `Jobs at ${count(places.size, "property", "properties")}` : undefined)} showBack />
      <Page className="max-w-4xl">
        {places.size ? Array.from(places.values(), (rows) => (
          <Section key={rows[0].propertyId} title={rows[0].propertyName} note={rows[0].propertyAddress} action={<Directions address={rows[0].propertyAddress} name={rows[0].propertyName} />} flush>
            <ul className="divide-y">{rows.map((row) => <li key={row.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-4 py-3">
              <div className="min-w-0"><p className="break-words font-medium">{row.title}</p><p className="break-words text-sm text-muted-foreground">{unitName(row.unitNumber, true)}{row.location && ` · ${row.location}`}</p></div>
              <span className="flex flex-wrap gap-1.5"><Status tone={PRIORITY[row.priority].tone}>{PRIORITY[row.priority].label}</Status><Status tone={REPAIR_STATUS[row.status].tone}>{REPAIR_STATUS[row.status].label}</Status></span>
            </li>)}</ul>
          </Section>)) : <Section flush><Loaded queries={[jobs]} what="your jobs"><Empty icon={MapPin} title="Nowhere to be">Properties with jobs for you show here, with directions.</Empty></Loaded></Section>}
      </Page>
      <BottomNavigation role="maintenance_staff" active="map" />
    </div>
  );
}
