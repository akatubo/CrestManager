import { Glance } from "@/components/app/attention";
import { Updated } from "@/components/app/updated";
import { Empty, Loaded, Page, Section, TextLink } from "@/components/app/ui";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { Header } from "@/components/layout/header";
import { MaintenanceCard } from "@/components/maintenance/maintenance-card";
import { useAuth } from "@/hooks/use-auth";
import { byUrgency, isOpenRepair, useJobs } from "@/lib/records";

const SHOWN = 5;

export default function MaintenanceStaffDashboard() {
  const { user } = useAuth(), jobs = useJobs(), all = jobs.data ?? [];
  const open = all.filter(isOpenRepair).sort(byUrgency), started = open.filter((row) => row.status === "in_progress").length, urgent = open.filter((row) => row.priority === "high").length;
  const number = (value: number) => jobs.data ? String(value) : "—";
  return (
    <div className="app-container">
      <Header title={`Hello, ${user?.name?.split(" ")[0] ?? ""}`} subtitle="Your repair jobs" showNotifications />
      <Page className="max-w-4xl">
        <Glance items={[
          { label: "To start", value: number(open.length - started), note: "Given to you", tone: "due", href: "/work-orders" },
          { label: "In progress", value: number(started), note: "Finish with a note", tone: "info", href: "/work-orders" },
          { label: "Urgent", value: number(urgent), note: "Do these first", tone: urgent ? "bad" : "quiet", href: "/work-orders" },
          { label: "Finished", value: number(all.length - open.length), note: "All time", tone: "good", href: "/history" },
        ]} />
        <div className="flex flex-wrap items-center justify-between gap-x-4"><h2 className="text-base font-semibold">Jobs to do</h2><Updated /></div>
        {open.length ? <div className="space-y-3">{open.slice(0, SHOWN).map((row) => <MaintenanceCard key={row.id} request={row} />)}{open.length > SHOWN && <TextLink href="/work-orders">See all {open.length} jobs</TextLink>}</div>
          : <Section flush><Loaded queries={[jobs]} what="your jobs"><Empty title="No jobs to do">New jobs show here when a manager gives them to you.</Empty></Loaded></Section>}
      </Page>
      <BottomNavigation role="maintenance_staff" active="dashboard" />
    </div>
  );
}
