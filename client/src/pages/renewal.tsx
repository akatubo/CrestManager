import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "wouter";
import { CheckCircle2, Printer } from "lucide-react";
import { Header } from "@/components/layout/header";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { FinancePage, QueryState, useAsk, useFinanceAction } from "@/components/finance/shared";
import { DocumentView } from "@/components/renewals/document";
import type { RenewalSummary } from "@/pages/renewals";
import { Page as Frame, type Question } from "@/components/app/ui";
import { rentText, showDate, showTime } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/hooks/use-auth";
import type { RentFrequency } from "@shared/rent";
import { longDate, rentChange, type RenewalDocument } from "@shared/renewal";
import { unitName } from "@shared/places";

type Detail = {
  renewal: Omit<RenewalSummary, "signedBy">; document: RenewalDocument; fingerprint: string; tenantName: string; landlordName: string; propertyName: string; unitNumber: string;
  previous: { rentAmount: string; rentFrequency: RentFrequency };
  signatures: { party: "landlord" | "tenant"; name: string; signedAt: string; matches: boolean }[];
  can: { decide: boolean; cancel: boolean; sign: boolean };
};

const statusText = ({ renewal, signatures, can }: Detail) => ({
  pending: can.decide ? "Waiting for you to approve." : "Waiting for the landlord to approve.",
  approved: `Approved. The new term starts on ${longDate(renewal.startDate)}.`,
  started: `The new term started on ${longDate(renewal.startDate)}.`,
  rejected: `Not approved${renewal.reason ? `: ${renewal.reason}` : "."}`,
  cancelled: `Cancelled${renewal.reason ? `: ${renewal.reason}` : "."}`,
})[renewal.status] + (["approved", "started"].includes(renewal.status) ? (signatures.length === 2 ? " Both sides have signed." : " It still applies if it isn't signed here, but both sides should sign.") : "");

const factsOf = ({ tenantName, propertyName, unitNumber, renewal }: Detail): Question["facts"] => [["Tenant", tenantName], ["Unit", `${propertyName}, ${unitName(unitNumber)}`], ["New term", `${showDate(renewal.startDate)} to ${showDate(renewal.endDate)}`], ["Rent", rentText(renewal.rentAmount, renewal.rentFrequency)]];

function Decide({ detail }: { detail: Detail }) {
  const { ask, dialog } = useAsk(), url = `/api/renewals/${detail.renewal.id}/decision`, facts = factsOf(detail);
  return <div className="flex flex-wrap gap-2">
    <Button onClick={() => ask({ title: "Approve this renewal?", body: "The new term and rent take effect when the current lease ends. Both sides can then sign.", confirm: "Approve renewal", facts }, { url, body: { approve: true, reason: "" }, said: "Renewal approved" })}>Approve renewal</Button>
    <Button variant="outline" onClick={() => ask({ title: "Turn down this renewal?", body: "The current lease carries on as it is.", confirm: "Don't approve", danger: true, facts, reason: { label: "Why not?", hint: "The manager will see this.", optional: true } }, { url, body: (reason?: string) => ({ approve: false, reason: reason ?? "" }), said: "Renewal not approved" })}>Don't approve</Button>{dialog}
  </div>;
}

function Cancel({ detail }: { detail: Detail }) {
  const { ask, dialog } = useAsk();
  return <div><Button variant="outline" size="sm" onClick={() => ask({ title: "Cancel this renewal?", body: "The current lease carries on as it is.", confirm: "Cancel renewal", danger: true, facts: factsOf(detail), reason: { label: "Why is it being cancelled?" } }, { url: `/api/renewals/${detail.renewal.id}/cancel`, body: (reason?: string) => ({ reason }), said: "Renewal cancelled" })}>Cancel this renewal</Button>{dialog}</div>;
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
    <Frame className="max-w-3xl">{children}</Frame>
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
          <div><p className="font-semibold">{detail.tenantName}</p><p className="text-sm text-slate-600">{detail.propertyName}, {unitName(detail.unitNumber)}</p></div>
          <p role="status">{statusText(detail)}</p>
          {change && <p className="text-sm text-slate-600">Rent compared with the current term: <span className="whitespace-nowrap">{change === "No change" ? "the same" : change}</span></p>}
          {detail.can.decide && <Decide detail={detail} />}
          {detail.can.cancel && !detail.can.decide && <Cancel detail={detail} />}
        </CardContent></Card>
        <Card className="print:border-0 print:shadow-none"><CardContent className="space-y-6 p-5">
          <DocumentView document={detail.document} />
          <section className="border-t pt-4 text-sm" aria-label="Signatures"><h3 className="font-semibold">Signatures</h3>
            {(["landlord", "tenant"] as const).map((party) => {
              const signed = detail.signatures.find((row) => row.party === party);
              return <div key={party} className="mt-3"><p className="text-slate-600">{party === "landlord" ? "Landlord" : "Tenant"}</p>
                {signed ? <p className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" /><span className="break-words"><strong>{signed.name}</strong>, signed in CrestManager on {showTime(signed.signedAt)}{!signed.matches && ". The agreement has changed since."}</span></p> : <p>Not signed yet</p>}</div>;
            })}
            <p className="mt-4 break-all text-xs text-slate-500">Document fingerprint: {detail.fingerprint}</p></section>
        </CardContent></Card>
        {detail.can.sign && <Sign id={detail.renewal.id} />}
        <Button variant="outline" className="print:hidden" onClick={() => window.print()}><Printer className="mr-2 h-4 w-4" />Print or save as PDF</Button>
      </div>}
    </QueryState></Page>
  );
}
