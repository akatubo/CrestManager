import { useState } from "react";
import { Updated } from "@/components/app/updated";
import { Choices, Empty, Loaded, Page, Section } from "@/components/app/ui";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { Header } from "@/components/layout/header";
import { MaintenanceCard } from "@/components/maintenance/maintenance-card";
import { count } from "@/lib/format";
import { byUrgency, isOpenRepair, useJobs, type Job } from "@/lib/records";

const SHOWS = [["all", "All"], ["ready", "To start"], ["started", "In progress"]] as const;
type Show = (typeof SHOWS)[number][0];
const fits = (row: Job, show: Show) => show === "all" || (row.status === "in_progress") === (show === "started");

export default function WorkOrders() {
  const jobs = useJobs(), [show, setShow] = useState<Show>("all");
  const open = (jobs.data ?? []).filter(isOpenRepair).sort(byUrgency), list = open.filter((row) => fits(row, show));
  return (
    <div className="app-container">
      <Header title="Jobs" subtitle={jobs.data && count(open.length, "job to do", "jobs to do")} showBack />
      <Page className="max-w-4xl">
        <div className="flex flex-wrap items-center justify-between gap-3"><Choices label="Show" value={show} onChange={setShow} options={SHOWS.map(([id, label]) => [id, label, jobs.data ? open.filter((row) => fits(row, id)).length : undefined] as const)} /><Updated /></div>
        {list.length ? <div className="space-y-3">{list.map((row) => <MaintenanceCard key={row.id} request={row} />)}</div>
          : <Section flush><Loaded queries={[jobs]} what="your jobs"><Empty title={show === "started" ? "Nothing in progress" : "No jobs to do"}>{show === "started" ? "Press Start work on a job when you arrive." : "New jobs show here when a manager gives them to you."}</Empty></Loaded></Section>}
      </Page>
      <BottomNavigation role="maintenance_staff" active="work-orders" />
    </div>
  );
}
