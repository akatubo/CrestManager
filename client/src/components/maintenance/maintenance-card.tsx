import { useState, type FormEvent } from "react";
import { MapPin } from "lucide-react";
import { Photos } from "@/components/app/photos";
import { Facts, Field, MoneyInput, Panel, SaveError, Status } from "@/components/app/ui";
import { useFinanceAction } from "@/components/finance/shared";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { money, showDate, showTime } from "@/lib/format";
import { showFirstProblem } from "@/lib/forms";
import { isOpenRepair, PRIORITY, REPAIR_STATUS, type Job } from "@/lib/records";
import { unitName } from "@shared/places";

/** Opens the phone's map app, or Google Maps in a browser. Only the address is passed on. */
export const Directions = ({ address, name }: { address: string; name: string }) => (
  <Button asChild variant="outline"><a href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${address}, Nigeria`)}`} target="_blank" rel="noopener noreferrer" aria-label={`Directions to ${name}`}><MapPin aria-hidden />Directions</a></Button>
);

function Finish({ job, done }: { job: Job; done: () => void }) {
  const [notes, setNotes] = useState(""), [cost, setCost] = useState(""), [tried, setTried] = useState(false);
  const save = useFinanceAction({ success: "Job finished", quiet: true, onSuccess: done });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setTried(true);
    if (!notes.trim()) return showFirstProblem(event);
    save.mutate({ method: "PATCH", url: `/api/maintenance/${job.id}`, body: { status: "completed", completionNotes: notes.trim(), actualCost: cost || undefined } });
  };
  return <form noValidate className="space-y-4" onSubmit={submit}>
    <Field label="What you did" error={tried && !notes.trim() && "Say what you did, so the manager can close this job."}>{(props) => <Textarea {...props} rows={4} maxLength={2000} value={notes} onChange={(event) => setNotes(event.target.value)} />}</Field>
    <Field label="What it cost" optional>{(props) => <MoneyInput {...props} value={cost} onChange={setCost} />}</Field>
    <p className="text-sm text-muted-foreground">You can't reopen a job once it's finished.</p>
    <SaveError error={save.error} />
    <Button type="submit" className="w-full" disabled={save.isPending}>{save.isPending ? "Saving…" : "Finish job"}</Button>
  </form>;
}

/** A job as the person doing it sees it. Managers and landlords use the repair page. */
export function MaintenanceCard({ request: row }: { request: Job }) {
  const [finishing, setFinishing] = useState(false), start = useFinanceAction({ success: "Work started", quiet: true });
  const open = isOpenRepair(row), notStarted = row.status === "open" || row.status === "scheduled", waits = !!row.estimatedCost && Number(row.estimatedCost) > Number(row.approvedCost ?? 0);
  const photos = Array.isArray(row.photos) ? (row.photos as unknown[]).filter((url): url is string => typeof url === "string") : [];
  return (
    <article className="space-y-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap gap-2">{open && <Status tone={PRIORITY[row.priority].tone}>{PRIORITY[row.priority].label}</Status>}<Status tone={REPAIR_STATUS[row.status].tone}>{REPAIR_STATUS[row.status].label}</Status></div>
      <div><h3 className="break-words font-semibold">{row.title}</h3><p className="text-sm text-muted-foreground">{row.propertyName}, {unitName(row.unitNumber)}</p><p className="mt-2 break-words text-sm">{row.description}</p></div>
      <Facts className="border-t" items={[["Address", row.propertyAddress], !!row.location && ["Where", row.location], ["Reported", showDate(row.createdAt)], open && !!row.scheduledDate && ["Planned", showTime(row.scheduledDate)], !open && ["Finished", showDate(row.completedAt ?? row.closedAt ?? row.createdAt)],
        !!row.estimatedCost && ["Estimate", money(row.estimatedCost)], !!row.actualCost && ["Cost", money(row.actualCost)]]} />
      {row.completionNotes && <p className="break-words text-sm"><span className="font-semibold">What was done:</span> {row.completionNotes}</p>}
      {photos.length > 0 && <Photos urls={photos} of={row.title} />}
      {waits && notStarted && <p className="rounded-lg bg-amber-100 p-3 text-sm text-amber-700">Waiting for the landlord to approve this cost. Work can't start yet.</p>}
      <SaveError error={start.error} />
      {open && <div className="flex flex-wrap gap-2">
        {notStarted && <Button disabled={start.isPending || waits} aria-label={`Start work: ${row.title}`} onClick={() => start.mutate({ method: "PATCH", url: `/api/maintenance/${row.id}`, body: { status: "in_progress" } })}>{start.isPending ? "Starting…" : "Start work"}</Button>}
        {row.status === "in_progress" && <Button aria-label={`Finish job: ${row.title}`} onClick={() => setFinishing(true)}>Finish job</Button>}
        <Directions address={row.propertyAddress} name={row.propertyName} />
      </div>}
      <Panel open={finishing} onClose={() => setFinishing(false)} title={`Finish: ${row.title}`} description={`${row.propertyName}, ${unitName(row.unitNumber)}`}>{finishing && <Finish job={row} done={() => setFinishing(false)} />}</Panel>
    </article>
  );
}
