import { useState } from "react";
import { History, SearchX } from "lucide-react";
import { Choices, Empty, Loaded, Page, SearchBox, Section } from "@/components/app/ui";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { Header } from "@/components/layout/header";
import { MaintenanceCard } from "@/components/maintenance/maintenance-card";
import { Button } from "@/components/ui/button";
import { count, daysSince } from "@/lib/format";
import { isOpenRepair, useJobs, type Job } from "@/lib/records";

const SHOWS = [["all", "All"], ["today", "Today"], ["week", "Last 7 days"], ["month", "Last 30 days"]] as const;
type Show = (typeof SHOWS)[number][0];
const DAYS: Record<Show, number> = { all: Infinity, today: 1, week: 7, month: 30 };
const finished = (row: Job) => row.completedAt ?? row.closedAt ?? row.createdAt;

export default function HistoryPage() {
  const jobs = useJobs(), [search, setSearch] = useState(""), [show, setShow] = useState<Show>("all"), [limit, setLimit] = useState(20);
  const text = search.trim().toLowerCase(), done = (jobs.data ?? []).filter((row) => !isOpenRepair(row)).sort((a, b) => +new Date(finished(b)) - +new Date(finished(a)));
  const found = done.filter((row) => !text || [row.title, row.description, row.location, row.propertyName, row.unitNumber].some((part) => part?.toLowerCase().includes(text)));
  const within = (id: Show) => found.filter((row) => daysSince(finished(row)) < DAYS[id]), list = within(show);
  return (
    <div className="app-container">
      <Header title="Finished jobs" subtitle={jobs.data && count(done.length, "job")} showBack />
      <Page className="max-w-4xl">
        <div className="space-y-3"><SearchBox label="Search finished jobs" value={search} onChange={setSearch} /><Choices label="Finished" value={show} onChange={setShow} options={SHOWS.map(([id, label]) => [id, label, jobs.data ? within(id).length : undefined] as const)} /></div>
        {list.length ? <div className="space-y-3">{list.slice(0, limit).map((row) => <MaintenanceCard key={row.id} request={row} />)}{list.length > limit && <div className="text-center"><Button variant="outline" onClick={() => setLimit(limit + 20)}>Show 20 more</Button></div>}</div>
          : <Section flush><Loaded queries={[jobs]} what="your jobs">{done.length ? <Empty icon={SearchX} title="No jobs match" action={<Button variant="outline" onClick={() => { setSearch(""); setShow("all"); }}>Clear search and filter</Button>} /> : <Empty icon={History} title="No finished jobs yet">Jobs you finish are kept here.</Empty>}</Loaded></Section>}
      </Page>
      <BottomNavigation role="maintenance_staff" active="history" />
    </div>
  );
}
