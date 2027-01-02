import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation, useParams } from "wouter";
import { FinancePage, QueryState, showDate, useFinanceAction } from "@/components/finance/shared";
import { RentTerms, termsReady, type Terms } from "@/components/app/rent-terms";
import { Field, MoneyInput } from "@/components/app/ui";
import { showFirstProblem } from "@/lib/forms";
import { DocumentView } from "@/components/renewals/document";
import type { EndingLease, RenewalList } from "@/pages/renewals";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/use-auth";
import { buildSchedule, fromKobo, toKobo } from "@shared/rent";
import { nextTerm, rentChange, renewalDocument, type RenewalDocument } from "@shared/renewal";
import { unitName } from "@shared/places";

const plain = (amount: string | null) => (amount ? String(Number(amount)) : "");

function Form({ lease }: { lease: EndingLease }) {
  const { user } = useAuth();
  const [, go] = useLocation();
  const term = nextTerm(lease.startDate, lease.endDate);
  const [endDate, setEndDate] = useState(term.endDate);
  const [terms, setTerms] = useState<Terms>({ frequency: lease.rentFrequency, rent: lease.rentFrequency === "custom" ? "" : plain(lease.rentAmount), custom: [{ dueDate: term.startDate, amount: lease.rentFrequency === "custom" ? plain(lease.rentAmount) : "" }] });
  const { frequency: rentFrequency, rent, custom } = terms, [tried, setTried] = useState(false);
  const [depositAmount, setDeposit] = useState(plain(lease.depositAmount));
  const [extraTerms, setExtra] = useState("");
  const landlord = user?.role === "landlord";
  const save = useFinanceAction({ success: landlord ? "Lease renewed" : "Sent to the landlord to approve", onSuccess: (result) => go(`/renewals/${result.id}`) });

  const isCustom = rentFrequency === "custom";
  const ready = endDate && termsReady(terms);
  let preview: RenewalDocument | undefined, problem = "", total = rent;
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

  return (
    <form noValidate className="space-y-5" onSubmit={(event) => {
      event.preventDefault(); setTried(true);
      if (!preview) return showFirstProblem(event);
      save.mutate({ url: `/api/leases/${lease.leaseId}/renewals`, body: { endDate, rentFrequency, rentAmount: isCustom ? custom[0].amount : rent, instalments: isCustom ? custom : undefined, depositAmount, extraTerms } });
    }}>
      <Card><CardContent className="space-y-4 p-5">
        <div><p className="font-semibold">{lease.tenantName}</p><p className="text-sm text-slate-600">{lease.propertyName}, {unitName(lease.unitNumber)} · current lease {showDate(lease.startDate)} to {showDate(lease.endDate)}</p></div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div><p className="text-sm font-medium">New term starts</p><p className="flex h-10 items-center">{showDate(term.startDate)}</p></div>
          <Field label="New term ends" error={tried && !endDate && "Choose when the new term ends."}>{(props) => <Input {...props} type="date" min={term.startDate} value={endDate} onChange={(event) => setEndDate(event.target.value)} />}</Field>
        </div>
        <RentTerms value={terms} onChange={setTerms} tried={tried} min={term.startDate} max={endDate || undefined} hint={change && (change === "No change" ? "Same as now." : `${change} on the current ${isCustom ? "total" : "rent"}.`)} />
        <div className="grid gap-5 sm:grid-cols-2"><Field label="Refundable deposit" optional>{(props) => <MoneyInput {...props} value={depositAmount} onChange={setDeposit} />}</Field></div>
        <div><Label htmlFor="extra">Additional terms (optional)</Label><Textarea id="extra" rows={4} maxLength={5000} value={extraTerms} onChange={(event) => setExtra(event.target.value)} />
          <p className="mt-1 text-xs text-slate-600">Each line becomes its own paragraph in the agreement.</p></div>
        {problem && <p role="alert" className="text-sm text-red-800">{problem}</p>}
      </CardContent></Card>
      {preview && <Card><CardContent className="p-5"><p className="mb-3 text-sm text-slate-600">This is the agreement the landlord and tenant will sign.</p><DocumentView document={preview} /></CardContent></Card>}
      <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : landlord ? "Renew lease" : "Send to landlord"}</Button>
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
