import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "wouter";
import { CheckCircle2, Printer } from "lucide-react";
import { Header } from "@/components/layout/header";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { FinancePage, QueryState, useFinanceAction } from "@/components/finance/shared";
import { DocumentView } from "@/components/renewals/document";
import type { RenewalSummary } from "@/pages/renewals";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/hooks/use-auth";
import type { RentFrequency } from "@shared/rent";
import { longDate, rentChange, type RenewalDocument } from "@shared/renewal";

type Detail = {
  renewal: Omit<RenewalSummary, "signedBy">; document: RenewalDocument; fingerprint: string; tenantName: string; landlordName: string; propertyName: string; unitNumber: string;
  previous: { rentAmount: string; rentFrequency: RentFrequency };
  signatures: { party: "landlord" | "tenant"; name: string; signedAt: string; matches: boolean }[];
  can: { decide: boolean; cancel: boolean; sign: boolean };
};
const signedOn = (value: string) => new Date(value).toLocaleString("en-GB", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" });

const statusText = ({ renewal, signatures, can }: Detail) => ({
  pending: can.decide ? "Waiting for you to approve." : "Waiting for the landlord to approve.",
  approved: `Approved. The new term starts on ${longDate(renewal.startDate)}.`,
  started: `The new term started on ${longDate(renewal.startDate)}.`,
  rejected: `Not approved${renewal.reason ? `: ${renewal.reason}` : "."}`,
  cancelled: `Cancelled${renewal.reason ? `: ${renewal.reason}` : "."}`,
})[renewal.status] + (["approved", "started"].includes(renewal.status) ? (signatures.length === 2 ? " Both sides have signed." : " It still applies if it isn't signed here, but both sides should sign.") : "");

function Decide({ id }: { id: string }) {
  const [refusing, setRefusing] = useState(false), [reason, setReason] = useState("");
  const decide = useFinanceAction({ success: "Saved" });
  const send = (approve: boolean) => decide.mutate({ url: `/api/renewals/${id}/decision`, body: { approve, reason } });
  return <div className="space-y-3">
    <div className="flex flex-wrap gap-2"><Button disabled={decide.isPending} onClick={() => send(true)}>Approve renewal</Button><Button variant="outline" aria-expanded={refusing} onClick={() => setRefusing(!refusing)}>Don't approve</Button></div>
    {refusing && <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); send(false); }}><Label htmlFor="refuse">Reason (optional)</Label><Input id="refuse" maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} /><Button type="submit" variant="outline" disabled={decide.isPending}>Send</Button></form>}
  </div>;
}

function Cancel({ id }: { id: string }) {
  const [open, setOpen] = useState(false), [reason, setReason] = useState("");
  const cancel = useFinanceAction({ success: "Renewal cancelled" });
  return <div className="space-y-3">
    <Button variant="outline" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>Cancel this renewal</Button>
    {open && <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); cancel.mutate({ url: `/api/renewals/${id}/cancel`, body: { reason } }); }}>
      <p className="text-sm text-slate-600">The current lease carries on as it is.</p>
      <Label htmlFor="cancel">Reason</Label><Input id="cancel" required minLength={3} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} />
      <Button type="submit" variant="destructive" disabled={cancel.isPending}>{cancel.isPending ? "Cancelling…" : "Cancel renewal"}</Button></form>}
  </div>;
}

function Sign({ id }: { id: string }) {
  const [name, setName] = useState(""), [agree, setAgree] = useState(false);
  const sign = useFinanceAction({ success: "Signed" });
  return <Card className="print:hidden"><CardContent className="p-5"><form className="space-y-4" onSubmit={(event) => { event.preventDefault(); sign.mutate({ url: `/api/renewals/${id}/sign`, body: { name, agree } }); }}>
    <h2 className="font-semibold">Sign this agreement</h2>
    <label className="flex items-start gap-3 text-sm"><input type="checkbox" required className="mt-0.5 h-5 w-5 shrink-0" checked={agree} onChange={(event) => setAgree(event.target.checked)} />I have read this agreement and I agree to it. Typing my name below is my signature.</label>
    <div><Label htmlFor="signature">Your full name, as it appears above</Label><Input id="signature" required maxLength={200} autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} /></div>
    <Button type="submit" disabled={sign.isPending}>{sign.isPending ? "Signing…" : "Sign"}</Button>
  </form></CardContent></Card>;
}

function Page({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  if (user?.role !== "tenant") return <FinancePage title="Lease renewal" subtitle="Agreement and signatures" current="/renewals">{children}</FinancePage>;
  return <div className="app-container">
    <div className="print:hidden"><Header title="Lease renewal" subtitle="Agreement and signatures" showBack bgColor="bg-tenant" /></div>
    <main className="mx-auto max-w-3xl p-4 pb-nav sm:p-6 print:p-0">{children}</main>
    <div className="print:hidden"><BottomNavigation role="tenant" active="profile" /></div>
  </div>;
}

export default function RenewalPage() {
  const { id } = useParams();
  const query = useQuery<Detail>({ queryKey: [`/api/renewals/${id}`], staleTime: 0 });
  const detail = query.data;
  const change = detail && rentChange({ amount: detail.previous.rentAmount, frequency: detail.previous.rentFrequency }, { amount: detail.renewal.rentAmount, frequency: detail.renewal.rentFrequency });
  return (
    <Page><QueryState query={query}>
      {detail && <div className="space-y-5">
        <Card className="print:hidden"><CardContent className="space-y-4 p-5">
          <div><p className="font-semibold">{detail.tenantName}</p><p className="text-sm text-slate-600">{detail.propertyName}, unit {detail.unitNumber}</p></div>
          <p role="status">{statusText(detail)}</p>
          {change && <p className="text-sm text-slate-600">Rent compared with the current term: {change === "No change" ? "the same" : change}</p>}
          {detail.can.decide && <Decide id={detail.renewal.id} />}
          {detail.can.cancel && !detail.can.decide && <Cancel id={detail.renewal.id} />}
        </CardContent></Card>
        <Card className="print:border-0 print:shadow-none"><CardContent className="space-y-6 p-5">
          <DocumentView document={detail.document} />
          <section className="border-t pt-4 text-sm" aria-label="Signatures"><h3 className="font-semibold">Signatures</h3>
            {(["landlord", "tenant"] as const).map((party) => {
              const signed = detail.signatures.find((row) => row.party === party);
              return <div key={party} className="mt-3"><p className="text-slate-600">{party === "landlord" ? "Landlord" : "Tenant"}</p>
                {signed ? <p className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" /><span className="break-words"><strong>{signed.name}</strong>, signed in CrestManager on {signedOn(signed.signedAt)}{!signed.matches && ". The agreement has changed since."}</span></p> : <p>Not signed yet</p>}</div>;
            })}
            <p className="mt-4 break-all text-xs text-slate-500">Document fingerprint: {detail.fingerprint}</p></section>
        </CardContent></Card>
        {detail.can.sign && <Sign id={detail.renewal.id} />}
        <Button variant="outline" className="print:hidden" onClick={() => window.print()}><Printer className="mr-2 h-4 w-4" />Print or save as PDF</Button>
      </div>}
    </QueryState></Page>
  );
}
