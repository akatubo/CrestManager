import { useState } from "react";
import { SearchX, UserRound, Wrench } from "lucide-react";
import { Choices, Empty, LinkRow, Loaded, Page, PropertyFilter, SearchBox, Section, Status } from "@/components/app/ui";
import { Updated } from "@/components/app/updated";
import { Header } from "@/components/layout/header";
import { Button } from "@/components/ui/button";
import { ageText, count, money, showDate, showTime } from "@/lib/format";
import { byUrgency, isOpenRepair, PRIORITY, REPAIR_STATUS, useProperties, useRepairs, type Repair } from "@/lib/records";

const SHOWS = [["todo", "To do"], ["new", "Not assigned"], ["active", "Under way"], ["done", "Done"]] as const;
type Show = (typeof SHOWS)[number][0];
const fits: Record<Show, (row: Repair) => boolean> = {
  todo: isOpenRepair, new: (row) => isOpenRepair(row) && !row.assignedTo,
  active: (row) => isOpenRepair(row) && !!row.assignedTo, done: (row) => !isOpenRepair(row),
};

export default function Maintenance() {
  const repairs = useRepairs(), properties = useProperties();
  const [show, setShow] = useState<Show>("todo"), [property, setProperty] = useState(""), [search, setSearch] = useState("");
  const nameOf = (id: string) => properties.data?.find((row) => row.id === id)?.name ?? "";
  const text = search.trim().toLowerCase();
  const rows = (repairs.data ?? []).filter((row) => (!property || row.propertyId === property) && (!text || [row.title, row.description, row.category, row.assigneeName, nameOf(row.propertyId)].some((part) => part?.toLowerCase().includes(text))));
  const list = rows.filter(fits[show]).sort(show === "done" ? (a, b) => +new Date(b.closedAt ?? b.completedAt ?? b.createdAt) - +new Date(a.closedAt ?? a.completedAt ?? a.createdAt) : byUrgency);
  const groups = show === "done" ? [["Done", list] as const] : (["high", "medium", "low"] as const).map((id) => [PRIORITY[id].label, list.filter((row) => row.priority === id)] as const);
  const filtered = !!text || !!property;
  return (
    <div className="app-container">
      <Header title="Maintenance" subtitle={repairs.data && count(repairs.data.filter(isOpenRepair).length, "open request")} showBack />
      <Page>
        <div className="space-y-3">
          <div className="flex flex-wrap gap-3"><SearchBox label="Search repairs" value={search} onChange={setSearch} /><PropertyFilter properties={properties.data ?? []} value={property} onChange={setProperty} /></div>
          <Choices label="Show" value={show} onChange={setShow} options={SHOWS.map(([id, label]) => [id, label, repairs.data ? rows.filter(fits[id]).length : undefined] as const)} />
        </div>
        <Updated className="!my-1 justify-end" />
        {!repairs.data || !list.length ? <Section flush><Loaded queries={[repairs]} what="repairs" rows={5}>
          {filtered ? <Empty icon={SearchX} title="No repairs match" action={<Button variant="outline" onClick={() => { setSearch(""); setProperty(""); }}>Clear search and filter</Button>} /> : <Empty icon={show === "done" ? Wrench : undefined} title={{ todo: "Nothing to fix", new: "Every repair has someone on it", active: "No work is under way", done: "No finished repairs yet" }[show]}>{show === "todo" ? "Requests from tenants show here, most urgent first." : undefined}</Empty>}
        </Loaded></Section> : groups.map(([title, items]) => items.length > 0 && (
          <Section key={title} title={<>{title} <span className="font-normal tabular-nums text-muted-foreground">{items.length}</span></>} flush><ul className="divide-y">{items.map((row) => (
            <li key={row.id}><LinkRow href={`/maintenance/${row.id}`}>
              <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1.5"><p className="min-w-0 break-words font-semibold">{row.title}</p>
                <span className="flex flex-wrap gap-1.5">{show !== "done" && <Status tone={PRIORITY[row.priority].tone}>{PRIORITY[row.priority].label}</Status>}<Status tone={REPAIR_STATUS[row.status].tone}>{REPAIR_STATUS[row.status].label}</Status></span></div>
              <p className="mt-1 break-words text-sm text-muted-foreground">{nameOf(row.propertyId)}{row.location && ` · ${row.location}`} · {show === "done" ? `finished ${showDate(row.completedAt ?? row.closedAt ?? row.createdAt)}` : ageText(row.createdAt) === "today" ? "reported today" : `waiting ${ageText(row.createdAt)}`}</p>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm"><span className={`flex items-center gap-1.5 ${row.assignedTo ? "" : "font-medium text-amber-700"}`}><UserRound className="h-4 w-4" aria-hidden />{row.assignedTo ? row.assigneeName ?? "Assigned" : "Nobody assigned"}</span>
                {row.status === "scheduled" && row.scheduledDate && <span>Planned {showTime(row.scheduledDate)}</span>}{(row.actualCost ?? row.estimatedCost) && <span className="tabular-nums">{money(row.actualCost ?? row.estimatedCost)}{row.actualCost ? "" : " estimate"}</span>}</p>
            </LinkRow></li>))}</ul></Section>))}
      </Page>
    </div>
  );
}
