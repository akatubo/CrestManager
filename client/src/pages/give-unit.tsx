import { useState } from "react";
import { Link, useLocation, useParams, useSearch } from "wouter";
import { SearchX } from "lucide-react";
import { Empty, Loaded, Page, Section } from "@/components/app/ui";
import { useUnitLease } from "@/components/app/unit-lease";
import { useAsk } from "@/components/finance/shared";
import { Header } from "@/components/layout/header";
import { Button } from "@/components/ui/button";
import { money, rentText, showDate } from "@/lib/format";
import { showFirstProblem } from "@/lib/forms";
import { useTenants } from "@/lib/records";
import { unitName } from "@shared/places";

/** A lease for someone who already has an account: a first unit, a new one after moving out, or a second. */
export default function GiveUnit() {
  const { id } = useParams<{ id: string }>(), params = new URLSearchParams(useSearch()), [, go] = useLocation();
  const tenants = useTenants(), homes = (tenants.data ?? []).filter((row) => row.id === id), tenant = homes[0], now = homes.filter((row) => row.unitId);
  const lease = useUnitLease({ propertyId: params.get("property") ?? "", unitId: params.get("unit") ?? "", required: true }), [tried, setTried] = useState(false);
  const { ask, dialog } = useAsk(() => go(`/tenants/${id}`, { replace: true }));
  const review = () => ask({
    title: `Start this lease for ${tenant.name}?`, confirm: "Start lease",
    body: "The unit will show as let, and they'll be told about their new lease.",
    facts: [["Tenant", tenant.name], ["Unit", `${lease.propertyName}, ${unitName(lease.unit!.unitNumber)}`], ["Starts", showDate(lease.start)], ["Ends", lease.end ? showDate(lease.end) : "No end date"],
      ["Rent", rentText(lease.rent, lease.terms.frequency)], !!lease.deposit && ["Deposit", money(lease.deposit)]],
  }, { url: "/api/leases", said: "Lease started", body: { tenantId: id, propertyId: lease.unit!.propertyId, unitId: lease.unit!.id, startDate: lease.start, endDate: lease.end || undefined, status: "active", ...lease.rentBody } });
  return (
    <div className="app-container">
      <Header title={tenant ? `New lease for ${tenant.name}` : "New lease"} showBack />
      <Page className="max-w-2xl"><Loaded queries={[tenants]} what="this tenant" rows={5}>
        {!tenant ? <Section flush><Empty icon={SearchX} title="Tenant not found" action={<Button asChild variant="outline"><Link href="/tenants">See all tenants</Link></Button>}>They may live at a property you can't open.</Empty></Section>
          : <form noValidate className="space-y-6" onSubmit={(event) => { event.preventDefault(); setTried(true); if (lease.ready) review(); else showFirstProblem(event); }}>
            {now.length > 0 && <p className="rounded-lg bg-brand-100 p-3 text-sm text-brand-800">{tenant.name} already lives in {now.map((row) => `${row.propertyName}, ${unitName(row.unitNumber)}`).join(" and ")}. This adds another unit. If they're moving, <Link href="/renewals" className="font-semibold underline underline-offset-4">end that lease</Link> as well.</p>}
            {lease.fields(tried)}
            <Button type="submit" className="w-full sm:w-auto">Check and start lease</Button>
          </form>}
      </Loaded></Page>
      {dialog}
    </div>
  );
}
