import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { UserPlus } from "lucide-react";
import { Empty, Field, Loaded, MoneyInput, Panel, SaveError } from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { money, phoneHref, showPhone } from "@/lib/format";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { PRIORITY, type Repair } from "@/lib/records";
import { lagosDate } from "@shared/rent";
import type { User } from "@shared/schema";

export type RepairTask = "assign" | "schedule" | "estimate" | "priority";

/** Saves a change to a repair, then refreshes everything that shows repairs. */
export function useRepairChange(id: string, done: () => void) {
  const { toast } = useToast();
  return useMutation({
    mutationFn: async ({ body }: { body: Record<string, unknown>; said: string }) => (await apiRequest("PATCH", `/api/maintenance/${id}`, body)).json(),
    onSuccess: (_, { said }) => { queryClient.invalidateQueries(); toast({ title: said }); done(); },
  });
}

function AddWorker({ propertyId, added }: { propertyId: string; added: (id: string) => void }) {
  const [email, setEmail] = useState(""), [name, setName] = useState(""), [tried, setTried] = useState(false);
  const add = useMutation({
    mutationFn: async () => (await apiRequest("POST", `/api/properties/${propertyId}/maintenance-staff`, { email: email.trim(), name: name.trim() || undefined })).json(),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ["/api/properties", propertyId, "maintenance-staff"] });
      const person = queryClient.getQueryData<User[]>(["/api/properties", propertyId, "maintenance-staff"])?.find((row) => row.email.toLowerCase() === email.trim().toLowerCase());
      if (person) added(person.id);
      if (!result?.temporaryPassword) { setEmail(""); setName(""); setTried(false); }
    },
  });
  const valid = /^\S+@\S+\.\S+$/.test(email.trim());
  // Shown once, so it stays on screen until they close it.
  if (add.data?.temporaryPassword) return (
    <div role="status" className="space-y-2 rounded-lg bg-green-100 p-3 text-sm text-green-700">
      <p className="font-semibold">{name || email} was added and chosen.</p>
      {add.data.inviteEmailSent ? <p>We emailed them an invitation to sign in.</p> : <p>The invitation email wasn't sent. Give them this temporary password privately: <strong className="break-all font-mono">{add.data.temporaryPassword}</strong>. You won't see it again.</p>}
    </div>
  );
  return (
    <form noValidate className="space-y-4 rounded-lg border p-4" onSubmit={(event) => { event.preventDefault(); setTried(true); if (valid) add.mutate(); }}>
      <Field label="Work email" error={tried && !valid && "Enter a full email address, such as name@company.com."}>{(props) => <Input {...props} type="email" autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} />}</Field>
      <Field label="Name" hint="Needed if they don't have a CrestManager account yet.">{(props) => <Input {...props} autoComplete="off" value={name} onChange={(event) => setName(event.target.value)} />}</Field>
      <SaveError error={add.error} />
      <Button type="submit" variant="outline" disabled={add.isPending}>{add.isPending ? "Adding…" : "Add to this property"}</Button>
    </form>
  );
}

const TITLES: Record<RepairTask, string> = { assign: "Who will do this?", schedule: "When will it be done?", estimate: "What will it cost?", priority: "How urgent is it?" };

/** The one panel for changing a repair. What was typed stays if saving fails. */
export function RepairPanel({ repair, task, onClose, asLandlord }: { repair: Repair; task: RepairTask | null; onClose: () => void; asLandlord: boolean }) {
  const [shown, setShown] = useState<RepairTask>("assign");
  const [person, setPerson] = useState(""), [adding, setAdding] = useState(false), [tried, setTried] = useState(false);
  const [day, setDay] = useState(""), [time, setTime] = useState("10:00"), [cost, setCost] = useState(""), [priority, setPriority] = useState(repair.priority);
  const save = useRepairChange(repair.id, onClose);
  const staff = useQuery<User[]>({ queryKey: ["/api/properties", repair.propertyId, "maintenance-staff"], enabled: task === "assign" });

  useEffect(() => {
    if (!task) return;
    const planned = repair.scheduledDate ? new Date(new Date(repair.scheduledDate).getTime() + 36e5).toISOString() : "";
    setShown(task); setPerson(repair.assignedTo ?? ""); setAdding(false); setTried(false); setDay(planned.slice(0, 10)); setTime(planned.slice(11, 16) || "10:00"); setCost(repair.estimatedCost ? String(Number(repair.estimatedCost)) : ""); setPriority(repair.priority); save.reset();
  }, [task]);

  const error = shown === "assign" ? !person && "Choose who will do the work." : shown === "schedule" ? (!day ? "Choose a day." : !time ? "Choose a time." : day < lagosDate() && "That day has passed. Choose today or later.") : shown === "estimate" ? !(Number(cost) > 0) && "Enter the expected cost." : false;
  const submit = (event: FormEvent) => {
    event.preventDefault(); setTried(true);
    if (error) return;
    if (shown === "assign") save.mutate({ body: { assignedTo: person }, said: `Assigned to ${staff.data?.find((row) => row.id === person)?.name ?? "them"}` });
    // Times are Nigerian time, wherever the phone thinks it is.
    if (shown === "schedule") save.mutate({ body: { status: "scheduled", scheduledDate: new Date(`${day}T${time}:00+01:00`).toISOString() }, said: "Repair scheduled" });
    if (shown === "estimate") save.mutate({ body: { estimatedCost: cost }, said: asLandlord ? "Cost saved and approved" : "Estimate saved" });
    if (shown === "priority") save.mutate({ body: { priority }, said: `Marked as ${PRIORITY[priority].label.toLowerCase()}` });
  };
  const option = "flex min-h-14 cursor-pointer items-center gap-3 rounded-lg border bg-card px-4 py-2.5 hover:bg-slate-50 has-[:checked]:border-primary has-[:checked]:bg-brand-50";

  return (
    <Panel open={!!task} onClose={() => !save.isPending && onClose()} title={TITLES[shown]} description={repair.title}
      footer={<><Button variant="outline" disabled={save.isPending} onClick={onClose}>Cancel</Button><Button type="submit" form="repair-change" disabled={save.isPending}>{save.isPending ? "Saving…" : shown === "assign" ? "Assign" : "Save"}</Button></>}>
      <form id="repair-change" noValidate onSubmit={submit} className="space-y-4">
        {shown === "assign" && <Loaded queries={[staff]} what="the people who do repairs here">
          {staff.data?.length ? <fieldset className="space-y-2"><legend className="mb-2 text-sm text-muted-foreground">People who do repairs at this property</legend>
            {staff.data.map((row) => <label key={row.id} className={option}><input type="radio" name="person" className="h-5 w-5 accent-[var(--primary)]" checked={person === row.id} onChange={() => setPerson(row.id)} /><span className="min-w-0 flex-1"><span className="block break-words font-medium">{row.name}</span>{row.phone && <a className="text-sm text-primary underline-offset-4 hover:underline" href={phoneHref(row.phone)}>{showPhone(row.phone)}</a>}</span></label>)}
          </fieldset> : <Empty icon={UserPlus} title="Nobody does repairs here yet">Add a person below. They get their own sign-in and only see work given to them.</Empty>}
        </Loaded>}
        {shown === "schedule" && <div className="grid grid-cols-2 gap-3">
          <Field label="Day" error={tried && error}>{(props) => <Input {...props} type="date" min={lagosDate()} value={day} onChange={(event) => setDay(event.target.value)} />}</Field>
          <Field label="Time">{(props) => <Input {...props} type="time" value={time} onChange={(event) => setTime(event.target.value)} />}</Field>
        </div>}
        {shown === "estimate" && <Field label="Expected cost" error={tried && error} hint={asLandlord ? "Saving this also approves it, so work can start." : `${Number(repair.approvedCost) > 0 ? `The landlord has approved up to ${money(repair.approvedCost)}. Above that, they` : "The landlord"} must approve the cost before work starts.`}>{(props) => <MoneyInput {...props} value={cost} onChange={setCost} />}</Field>}
        {shown === "priority" && <fieldset className="space-y-2"><legend className="sr-only">Priority</legend>
          {(["high", "medium", "low"] as const).map((id) => <label key={id} className={option}><input type="radio" name="priority" className="h-5 w-5 accent-[var(--primary)]" checked={priority === id} onChange={() => setPriority(id)} /><span><span className="block font-medium">{PRIORITY[id].label}</span><span className="text-sm text-muted-foreground">{{ high: "Unsafe, or getting worse by the day", medium: "Needs doing, but can be planned", low: "Can wait for a convenient time" }[id]}</span></span></label>)}
        </fieldset>}
        {shown === "assign" && tried && error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <SaveError error={save.error} />
      </form>
      {shown === "assign" && !staff.isLoading && !staff.isError && <div className="mt-4 border-t pt-4">
        {adding || !staff.data?.length ? <AddWorker propertyId={repair.propertyId} added={setPerson} /> : <Button variant="ghost" onClick={() => setAdding(true)}><UserPlus aria-hidden />Add someone else</Button>}
      </div>}
    </Panel>
  );
}
