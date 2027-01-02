import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FinancePage, QueryState, naira, selectClass, showDate, useAsk, useFinanceAction } from "@/components/finance/shared";
import { Status } from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/use-auth";
import { lagosDate } from "@shared/rent";
import type { ManagementAgreement, Property, Unit } from "@shared/schema";
import { unitName } from "@shared/places";

type Collector = "manager" | "landlord";
type Exception = { propertyId: string; unitId: string | null; collector: Collector };
type Agreement = ManagementAgreement & { inForce: boolean; awaitingMe: boolean; counterpartyName: string; collectors: Exception[] };
type Person = { id: string; name: string };

const TYPES = [["tenancy", "Annual / long-term rent"], ["shortlet", "Shortlets"], ["hotel", "Hotels"]] as const;
const freshFees = () => Object.fromEntries(TYPES.flatMap(([type]) => [[`${type}FeePercent`, "5"], [`${type}FeeFixed`, "0"]])) as Record<string, string>;
const feeText = (row: Agreement, type: (typeof TYPES)[number][0]) => `${Number(row[`${type}FeePercent`])}%${Number(row[`${type}FeeFixed`]) > 0 ? ` + ${naira(row[`${type}FeeFixed`])}` : ""}`;
const collectorText = (collector: Collector) => (collector === "manager" ? "Manager receives" : "Landlord receives");

function UnitPicker({ row, onChange }: { row: Exception; onChange: (unitId: string | null) => void }) {
  const units = useQuery<Unit[]>({ queryKey: ["/api/properties", row.propertyId, "units"], enabled: !!row.propertyId });
  return (
    <select aria-label="Unit" className={selectClass} value={row.unitId ?? ""} onChange={(event) => onChange(event.target.value || null)}>
      <option value="">Whole property</option>
      {(units.data ?? []).map((unit) => <option key={unit.id} value={unit.id}>{unitName(unit.unitNumber, true)}</option>)}
    </select>
  );
}

export default function Agreements() {
  const { user } = useAuth();
  const agreements = useQuery<Agreement[]>({ queryKey: ["/api/agreements"] });
  const people = useQuery<Person[]>({ queryKey: ["/api/counterparties"] });
  const properties = useQuery<Property[]>({ queryKey: ["/api/properties"] });
  const [open, setOpen] = useState(false);
  const [counterpartyId, setCounterpartyId] = useState("");
  const [startDate, setStartDate] = useState(lagosDate());
  const [defaultCollector, setDefaultCollector] = useState<Collector>("manager");
  const [fees, setFees] = useState(freshFees);
  const [notes, setNotes] = useState("");
  const [exceptions, setExceptions] = useState<Exception[]>([]);
  const propose = useFinanceAction({ success: "Terms sent for confirmation", onSuccess: () => { setOpen(false); setExceptions([]); setNotes(""); } });
  const { ask, dialog } = useAsk();
  const other = user?.role === "landlord" ? "manager" : "landlord";
  const shared = (properties.data ?? []).filter((property) => (user?.role === "landlord" ? property.managerId : property.ownerId) === counterpartyId);
  const change = (index: number, patch: Partial<Exception>) => setExceptions(exceptions.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  const nameOf = (id: string) => properties.data?.find((property) => property.id === id)?.name ?? "Property";

  const answer = (row: Agreement, confirm: boolean) => ask({
    title: confirm ? `Agree these terms with ${row.counterpartyName}?` : row.awaitingMe ? "Decline these terms?" : "Withdraw these terms?", confirm: confirm ? "Confirm terms" : row.awaitingMe ? "Decline" : "Withdraw", danger: !confirm,
    body: confirm ? "They apply to leases, bookings and payouts added from now on. Existing leases keep the terms they started with." : "Nothing changes until new terms are agreed.",
    facts: [["Starts", showDate(row.startDate)], ["Payments", collectorText(row.defaultCollector)], ...TYPES.map(([type, label]) => [label, feeText(row, type)] as const)],
  }, { url: `/api/agreements/${row.id}/decision`, body: { confirm }, said: confirm ? "Terms confirmed" : row.awaitingMe ? "Terms declined" : "Terms withdrawn" });

  return (
    <FinancePage title="Management terms" subtitle="Fees, and who receives the rent" current="/agreements"
      action={<Button onClick={() => setOpen(!open)} aria-expanded={open}>{open ? "Close" : "Propose terms"}</Button>}>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-xl text-sm text-slate-600">
          Terms start once your {other} confirms them. New terms apply to leases added afterwards; existing leases keep the terms they started with.
        </p>
      </div>

      {open && (
        <Card className="mb-6"><CardContent className="p-5">
          <form className="space-y-5" onSubmit={(event) => { event.preventDefault(); propose.mutate({ url: "/api/agreements", body: { counterpartyId, startDate, defaultCollector, ...fees, notes: notes || undefined, collectors: exceptions } }); }}>
            <div className="grid gap-4 md:grid-cols-3">
              <div><Label htmlFor="person" className="capitalize">{other}</Label>
                <select id="person" required className={selectClass} value={counterpartyId} onChange={(event) => { setCounterpartyId(event.target.value); setExceptions([]); }}>
                  <option value="">Choose…</option>
                  {(people.data ?? []).map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
                </select></div>
              <div><Label htmlFor="start">Starts on</Label><Input id="start" type="date" required value={startDate} onChange={(event) => setStartDate(event.target.value)} /></div>
              <div><Label htmlFor="collector">Who receives payments?</Label>
                <select id="collector" className={selectClass} value={defaultCollector} onChange={(event) => setDefaultCollector(event.target.value as Collector)}>
                  <option value="manager">Manager, who then pays the landlord</option>
                  <option value="landlord">Landlord directly</option>
                </select></div>
            </div>

            <fieldset>
              <legend className="text-sm font-semibold">Management fees</legend>
              <p className="mb-3 text-xs text-slate-600">The percentage is taken on money received, before expenses. A fixed fee is added once per rent instalment, shortlet booking or hotel payout. For hotels, the percentage is taken on what the hotel pays out after its deductions.</p>
              <div className="space-y-3">
                {TYPES.map(([type, label]) => (
                  <div key={type} className="grid grid-cols-2 items-end gap-3 md:grid-cols-3">
                    <p className="col-span-2 text-sm font-medium md:col-span-1 md:pb-2">{label}</p>
                    <div><Label htmlFor={`${type}-percent`}>Percent (%)</Label><Input id={`${type}-percent`} type="number" min="0" max="100" step="0.01" required value={fees[`${type}FeePercent`]} onChange={(event) => setFees({ ...fees, [`${type}FeePercent`]: event.target.value })} /></div>
                    <div><Label htmlFor={`${type}-fixed`}>Fixed (₦)</Label><Input id={`${type}-fixed`} type="number" min="0" step="0.01" required value={fees[`${type}FeeFixed`]} onChange={(event) => setFees({ ...fees, [`${type}FeeFixed`]: event.target.value })} /></div>
                  </div>
                ))}
              </div>
            </fieldset>

            <fieldset>
              <legend className="text-sm font-semibold">Exceptions</legend>
              <p className="mb-3 text-xs text-slate-600">Use these if someone else receives payments for a particular property or unit.</p>
              <div className="space-y-3">
                {exceptions.map((row, index) => (
                  <div key={index} className="grid gap-2 rounded-lg border p-3 md:grid-cols-[1fr_1fr_1fr_auto]">
                    <select aria-label="Property" required className={selectClass} value={row.propertyId} onChange={(event) => change(index, { propertyId: event.target.value, unitId: null })}>
                      <option value="">Choose a property…</option>
                      {shared.map((property) => <option key={property.id} value={property.id}>{property.name}</option>)}
                    </select>
                    <UnitPicker row={row} onChange={(unitId) => change(index, { unitId })} />
                    <select aria-label="Who receives payments" className={selectClass} value={row.collector} onChange={(event) => change(index, { collector: event.target.value as Collector })}>
                      <option value="manager">Manager receives</option><option value="landlord">Landlord receives</option>
                    </select>
                    <Button type="button" variant="outline" onClick={() => setExceptions(exceptions.filter((_, i) => i !== index))}>Remove</Button>
                  </div>
                ))}
              </div>
              <Button type="button" variant="outline" size="sm" className="mt-3" disabled={!counterpartyId} onClick={() => setExceptions([...exceptions, { propertyId: "", unitId: null, collector: defaultCollector === "manager" ? "landlord" : "manager" }])}>Add an exception</Button>
            </fieldset>

            <div><Label htmlFor="notes">Notes (optional)</Label><Textarea id="notes" maxLength={2000} value={notes} onChange={(event) => setNotes(event.target.value)} /></div>
            <Button type="submit" disabled={propose.isPending}>{propose.isPending ? "Sending…" : `Send to ${other} to confirm`}</Button>
          </form>
        </CardContent></Card>
      )}

      <QueryState query={agreements} empty={!agreements.data?.length && "No terms agreed yet. Until terms are confirmed, rent is recorded but no fee or balance is worked out."}>
        <div className="space-y-4">
          {(agreements.data ?? []).map((row) => (
            <Card key={row.id}><CardContent className="p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-semibold">{row.counterpartyName}</h2>
                <Status tone={row.inForce ? "good" : row.status === "proposed" ? "due" : row.status === "declined" ? "bad" : "quiet"}>
                  {row.inForce ? "In force" : row.status === "proposed" ? (row.awaitingMe ? "Needs your answer" : "Waiting for them") : row.status === "declined" ? "Declined" : row.startDate > lagosDate() ? "Starts later" : "Replaced"}
                </Status>
              </div>
              <p className="mt-1 text-sm text-slate-600">From {showDate(row.startDate)} · {collectorText(row.defaultCollector)} payments</p>
              <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
                {TYPES.map(([type, label]) => (
                  <div key={type}><dt className="text-slate-600">{label}</dt><dd className="font-medium">{feeText(row, type)}</dd></div>
                ))}
              </dl>
              {row.collectors.length > 0 && <ul className="mt-3 list-disc pl-5 text-sm text-slate-600">{row.collectors.map((entry, i) => <li key={i}>{nameOf(entry.propertyId)}{entry.unitId ? " (one unit)" : ""}: {collectorText(entry.collector).toLowerCase()}</li>)}</ul>}
              {row.notes && <p className="mt-3 whitespace-pre-wrap text-sm">{row.notes}</p>}
              {row.status === "proposed" && (
                <div className="mt-4 flex gap-2">
                  {row.awaitingMe && <Button size="sm" onClick={() => answer(row, true)}>Confirm terms</Button>}
                  <Button size="sm" variant="outline" onClick={() => answer(row, false)}>{row.awaitingMe ? "Decline" : "Withdraw"}</Button>
                </div>
              )}
            </CardContent></Card>
          ))}
        </div>
      </QueryState>{dialog}
    </FinancePage>
  );
}
