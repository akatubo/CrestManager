import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation, useParams } from "wouter";
import { FinancePage, QueryState, selectClass, showDate, useFinanceAction } from "@/components/finance/shared";
import { DocumentView } from "@/components/renewals/document";
import type { EndingLease, RenewalList } from "@/pages/renewals";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/use-auth";
import { buildSchedule, frequencyLabel, fromKobo, toKobo, type RentFrequency } from "@shared/rent";
import { nextTerm, rentChange, renewalDocument } from "@shared/renewal";

const plain = (amount: string | null) => (amount ? String(Number(amount)) : "");

function Form({ lease }: { lease: EndingLease }) {
  const { user } = useAuth();
  const [, go] = useLocation();
  const term = nextTerm(lease.startDate, lease.endDate);
  const [endDate, setEndDate] = useState(term.endDate);
  const [rentFrequency, setFrequency] = useState<RentFrequency>(lease.rentFrequency);
  const [rent, setRent] = useState(lease.rentFrequency === "custom" ? "" : plain(lease.rentAmount));
  const [custom, setCustom] = useState([{ dueDate: term.startDate, amount: lease.rentFrequency === "custom" ? plain(lease.rentAmount) : "" }]);
  const [depositAmount, setDeposit] = useState(plain(lease.depositAmount));
  const [extraTerms, setExtra] = useState("");
  const landlord = user?.role === "landlord";
  const save = useFinanceAction({ success: landlord ? "Lease renewed" : "Sent to the landlord to approve", onSuccess: (result) => go(`/renewals/${result.id}`) });

  const isCustom = rentFrequency === "custom";
  const ready = endDate && (isCustom ? custom.every((row) => row.dueDate && row.amount) : rent);
  let preview, problem = "", total = rent;
  if (ready) try {
    const instalments = buildSchedule({ frequency: rentFrequency, start: term.startDate, end: endDate, amount: rent || "0", custom });
    if (!instalments.length) throw new Error("The new term must end after it starts");
    if (isCustom) total = fromKobo(custom.reduce((sum, row) => sum + toKobo(row.amount), BigInt(0)));
    preview = renewalDocument({
      landlord: lease.landlordName, tenant: lease.tenantName, manager: lease.managerName, unit: lease.unitNumber, property: lease.propertyName, address: lease.address,
      previousEnd: lease.endDate, startDate: term.startDate, endDate, rentAmount: total, rentFrequency, instalments, depositAmount: depositAmount || null, extraTerms,
    });
  } catch (error) { problem = error instanceof Error ? error.message : "Check the dates and amounts"; }
  const change = total && !problem ? rentChange({ amount: lease.rentAmount, frequency: lease.rentFrequency }, { amount: total, frequency: rentFrequency }) : null;
  const edit = (index: number, part: object) => setCustom(custom.map((row, i) => (i === index ? { ...row, ...part } : row)));

  return (
    <form className="space-y-5" onSubmit={(event) => {
      event.preventDefault();
      save.mutate({ url: `/api/leases/${lease.leaseId}/renewals`, body: { endDate, rentFrequency, rentAmount: isCustom ? custom[0].amount : rent, instalments: isCustom ? custom : undefined, depositAmount, extraTerms } });
    }}>
      <Card><CardContent className="space-y-4 p-5">
        <div><p className="font-semibold">{lease.tenantName}</p><p className="text-sm text-slate-600">{lease.propertyName}, unit {lease.unitNumber} · current lease {showDate(lease.startDate)} to {showDate(lease.endDate)}</p></div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div><p className="text-sm font-medium">New term starts</p><p className="flex h-10 items-center">{showDate(term.startDate)}</p></div>
          <div><Label htmlFor="endDate">New term ends</Label><Input id="endDate" type="date" required min={term.startDate} value={endDate} onChange={(event) => setEndDate(event.target.value)} /></div>
          <div><Label htmlFor="frequency">Rent is paid</Label><select id="frequency" className={selectClass} value={rentFrequency} onChange={(event) => setFrequency(event.target.value as RentFrequency)}>
            <option value="annual">Yearly</option><option value="biannual">Every 6 months</option><option value="quarterly">Every 3 months</option><option value="monthly">Monthly</option><option value="custom">Custom instalments</option></select></div>
          {!isCustom && <div><Label htmlFor="rent">Rent per {frequencyLabel[rentFrequency]} (₦)</Label><Input id="rent" type="number" min="0.01" step="0.01" required value={rent} onChange={(event) => setRent(event.target.value)} />
            {change && <p className="mt-1 text-sm text-slate-600">{change === "No change" ? "Same as now" : `${change} on the current rent`}</p>}</div>}
          <div><Label htmlFor="deposit">Refundable deposit (₦)</Label><Input id="deposit" type="number" min="0" step="0.01" value={depositAmount} onChange={(event) => setDeposit(event.target.value)} /></div>
        </div>
        {isCustom && <div className="space-y-2">
          {custom.map((row, index) => <div key={index} className="flex flex-wrap gap-2">
            <Input className="min-w-0 flex-1 basis-36" aria-label={`Instalment ${index + 1} due date`} type="date" required min={term.startDate} max={endDate} value={row.dueDate} onChange={(event) => edit(index, { dueDate: event.target.value })} />
            <Input className="min-w-0 flex-1 basis-32" aria-label={`Instalment ${index + 1} amount`} type="number" min="0.01" step="0.01" placeholder="Amount (₦)" required value={row.amount} onChange={(event) => edit(index, { amount: event.target.value })} />
            {custom.length > 1 && <Button type="button" variant="outline" onClick={() => setCustom(custom.filter((_, i) => i !== index))}>Remove</Button>}</div>)}
          <Button type="button" variant="outline" size="sm" onClick={() => setCustom([...custom, { dueDate: "", amount: "" }])}>Add instalment</Button>
          {change && <p className="text-sm text-slate-600">{change === "No change" ? "Same total as now" : `${change} on the current total`}</p>}
        </div>}
        <div><Label htmlFor="extra">Additional terms (optional)</Label><Textarea id="extra" rows={4} maxLength={5000} value={extraTerms} onChange={(event) => setExtra(event.target.value)} />
          <p className="mt-1 text-xs text-slate-600">Each line becomes its own paragraph in the agreement.</p></div>
        {problem && <p role="alert" className="text-sm text-red-800">{problem}</p>}
      </CardContent></Card>
      {preview && <Card><CardContent className="p-5"><p className="mb-3 text-sm text-slate-600">This is the agreement the landlord and tenant will sign.</p><DocumentView document={preview} /></CardContent></Card>}
      <Button type="submit" disabled={save.isPending || !preview}>{save.isPending ? "Saving…" : landlord ? "Renew lease" : "Send to landlord"}</Button>
    </form>
  );
}

export default function RenewLease() {
  const { leaseId } = useParams();
  const query = useQuery<RenewalList>({ queryKey: ["/api/renewals"] });
  const lease = query.data?.leases.find((row) => row.leaseId === leaseId);
  const open = lease?.renewal?.status === "pending" || lease?.renewal?.status === "approved";
  return (
    <FinancePage title="Renew lease" subtitle="Agree the next term" current="/renewals">
      <QueryState query={query} empty={query.data && (!lease ? "This lease can't be renewed. It may have ended or have no end date." : open && "This lease already has a renewal.")}>
        {lease && <Form key={lease.leaseId} lease={lease} />}
      </QueryState>
    </FinancePage>
  );
}
