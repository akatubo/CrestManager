import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useSearch } from "wouter";
import { RentTerms, termsReady, type Terms } from "@/components/app/rent-terms";
import { NewAccount } from "@/components/app/new-account";
import { Field, Loaded, LoadError, Page, SaveError, Section, selectClass } from "@/components/app/ui";
import { Header } from "@/components/layout/header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { isEmail, showFirstProblem } from "@/lib/forms";
import { money, showDate } from "@/lib/format";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useProperties } from "@/lib/records";
import { buildSchedule } from "@shared/rent";
import type { Unit } from "@shared/schema";

type Added = { user: { id: string; name: string; email: string }; temporaryPassword: string; inviteEmailSent: boolean };
const EMPTY = { name: "", email: "", phone: "", leaseStart: "", leaseEnd: "" };
const NO_TERMS: Terms = { frequency: "annual", rent: "", custom: [{ dueDate: "", amount: "" }] };

export default function AddTenant() {
  const params = new URLSearchParams(useSearch()), properties = useProperties();
  const [value, setValue] = useState(EMPTY), [terms, setTerms] = useState(NO_TERMS), [propertyId, setProperty] = useState(params.get("property") ?? ""), [unitId, setUnit] = useState(params.get("unit") ?? "");
  const [tried, setTried] = useState(false), [added, setAdded] = useState<Added | null>(null);
  const set = (part: Partial<typeof value>) => setValue({ ...value, ...part });
  const units = useQuery<Unit[]>({ queryKey: ["/api/properties", propertyId, "units"], enabled: !!propertyId });
  const empty = (units.data ?? []).filter((unit) => unit.status === "vacant" && unit.rentalType === "tenancy"), unit = empty.find((row) => row.id === unitId);
  const { leaseStart: start, leaseEnd: end } = value, custom = terms.frequency === "custom";

  let preview: ReturnType<typeof buildSchedule> = [], problem = "";
  if (unit && start && end && end >= start && termsReady(terms)) try { preview = buildSchedule({ frequency: terms.frequency, start, end, amount: terms.rent || "0", custom: terms.custom }); } catch (error) { problem = error instanceof Error ? error.message : "Check the dates and amounts."; }
  const wrong = {
    name: !value.name.trim() && "Enter their full name.", email: !isEmail(value.email) && "Enter a full email address, such as name@example.com.",
    start: !!unit && !start && "Choose when the lease starts.",
    end: !!unit && (end && start && end < start ? "The end must be after the start." : !end && terms.frequency !== "monthly" && "Choose when the lease ends, so the rent dates can be worked out."),
  };
  const save = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/tenants", {
      name: value.name.trim(), email: value.email.trim(), phone: value.phone.trim() || undefined,
      // For agreed instalments the server adds up the total itself.
      ...(unit ? { unitId: unit.id, leaseStart: start, leaseEnd: end || undefined, rentFrequency: terms.frequency, rentAmount: custom ? terms.custom[0].amount : terms.rent, instalments: custom ? terms.custom : undefined } : {}),
    })).json() as Promise<Added>,
    onSuccess: (result) => { queryClient.invalidateQueries(); setAdded(result); window.scrollTo(0, 0); },
  });
  const ready = !Object.values(wrong).some(Boolean) && !problem && (!unit || termsReady(terms));
  const again = () => { setAdded(null); setValue(EMPTY); setTerms(NO_TERMS); setUnit(""); setTried(false); };

  if (added) return (
    <div className="app-container"><Header title="Tenant added" showBack /><Page className="max-w-2xl">
      <NewAccount title={`${added.user.name} has been added`} name={added.user.name} email={added.user.email} emailed={added.inviteEmailSent} password={added.temporaryPassword}
        actions={<><Button asChild><Link href={`/tenants/${added.user.id}`}>View tenant</Link></Button><Button variant="outline" onClick={again}>Add another</Button></>}>
        {!unit && <p className="text-sm text-muted-foreground">They don't have a unit yet.</p>}
      </NewAccount></Page></div>
  );
  return (
    <div className="app-container">
      <Header title="Add a tenant" showBack />
      <Page className="max-w-2xl"><form noValidate className="space-y-6" onSubmit={(event) => { event.preventDefault(); setTried(true); if (ready) save.mutate(); else showFirstProblem(event); }}>
        <Section title="Who they are"><div className="space-y-5">
          <Field label="Full name" error={tried && wrong.name}>{(props) => <Input {...props} maxLength={200} autoComplete="off" value={value.name} onChange={(event) => set({ name: event.target.value })} />}</Field>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Email" hint="They sign in with this." error={tried && wrong.email}>{(props) => <Input {...props} type="email" inputMode="email" autoComplete="off" autoCapitalize="none" value={value.email} onChange={(event) => set({ email: event.target.value })} />}</Field>
            <Field label="Phone" optional>{(props) => <Input {...props} type="tel" autoComplete="off" placeholder="+234 803 000 0000" value={value.phone} onChange={(event) => set({ phone: event.target.value })} />}</Field>
          </div></div></Section>
        <Section title="Their unit" note="Choose it now to set up their lease and rent dates."><Loaded queries={[properties]} what="your properties" rows={2}><div className="grid gap-5 sm:grid-cols-2">
          <Field label="Property" optional>{(props) => <select {...props} className={selectClass} value={propertyId} onChange={(event) => { setProperty(event.target.value); setUnit(""); }}><option value="">None yet</option>{properties.data?.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select>}</Field>
          {propertyId && !units.isError && <Field label="Empty unit" hint={units.data && !empty.length ? "No empty units for long-term lets in this property." : unit ? `Usual rent ${money(unit.rentAmount)}` : undefined}>{(props) => <select {...props} className={selectClass} disabled={!empty.length} value={unit?.id ?? ""} onChange={(event) => setUnit(event.target.value)}><option value="">{units.isLoading ? "Loading…" : "Choose…"}</option>{empty.map((row) => <option key={row.id} value={row.id}>Unit {row.unitNumber}</option>)}</select>}</Field>}
        </div>{units.isError && <LoadError queries={[units]} what="the units" />}</Loaded></Section>
        {unit && <Section title="Lease and rent"><div className="space-y-5">
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Lease starts" error={tried && wrong.start}>{(props) => <Input {...props} type="date" value={start} onChange={(event) => set({ leaseStart: event.target.value })} />}</Field>
            <Field label="Lease ends" optional={terms.frequency === "monthly"} error={(tried || (!!start && !!end && end < start)) && wrong.end}>{(props) => <Input {...props} type="date" min={start || undefined} value={end} onChange={(event) => set({ leaseEnd: event.target.value })} />}</Field>
          </div>
          <RentTerms value={terms} onChange={setTerms} tried={tried} min={start || undefined} max={end || undefined} />
          {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
          {preview.length > 0 && <div className="rounded-lg bg-slate-100 p-3 text-sm"><p className="font-semibold">Rent will be due</p>
            <dl className="mt-1">{preview.slice(0, 6).map((row) => <div key={row.dueDate} className="flex justify-between gap-4 py-0.5"><dt>{showDate(row.dueDate)}</dt><dd className="tabular-nums">{money(row.amount)}</dd></div>)}</dl>{preview.length > 6 && <p className="mt-1 text-muted-foreground">and {preview.length - 6} more</p>}</div>}
        </div></Section>}
        <p className="text-sm text-muted-foreground">We create an account for them and email a one-time password.</p>
        <SaveError error={save.error} />
        <Button type="submit" className="w-full sm:w-auto" disabled={save.isPending}>{save.isPending ? "Adding…" : "Add tenant"}</Button>
      </form></Page>
    </div>
  );
}
