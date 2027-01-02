import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "wouter";
import { Mail, Phone, Plus, ReceiptText, SearchX, Wallet, Wrench } from "lucide-react";
import { Empty, Facts, LinkRow, Loaded, Page, Section, Status, TextLink, type Tone } from "@/components/app/ui";
import { Header } from "@/components/layout/header";
import { PaymentRecords } from "@/components/payments/payment-records";
import { RecordPayment } from "@/components/payments/record-payment";
import { RentRows } from "@/components/payments/rent-rows";
import { Button } from "@/components/ui/button";
import { useAccess, useAuth } from "@/hooks/use-auth";
import { opens } from "@/lib/access";
import { ageText, count, money, phoneHref, rentText, showDate, showPhone } from "@/lib/format";
import { isOpenRepair, PRIORITY, REPAIR_STATUS, rentState, total, useRent, useRepairs, useTenants, type PaymentRow, type RentRow, type TenantRow } from "@/lib/records";
import type { RenewalList } from "@/pages/renewals";
import { standing } from "@/pages/tenants";
import { unitName } from "@shared/places";

const KEEP = 6;

export default function TenantPage() {
  const { id } = useParams<{ id: string }>(), { user } = useAuth();
  const access = useAccess(), seesRent = opens(access, "/rent-schedule"), seesRepairs = opens(access, "/maintenance"), seesPayments = access.can("record_money", "confirm_money") || access.sees("rent");
  const tenants = useTenants(), rent = useRent(), repairs = useRepairs();
  const payments = useQuery<PaymentRow[]>({ queryKey: ["/api/payments"], enabled: seesPayments }), renewals = useQuery<RenewalList>({ queryKey: ["/api/renewals"] });
  const [paying, setPaying] = useState<RentRow | "choose" | null>(null), [allRent, setAllRent] = useState(false), [allPaid, setAllPaid] = useState(false);

  const rents = (rent.data ?? []).filter((row) => row.tenantId === id).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const homes = (tenants.data ?? []).filter((row) => row.id === id), found = homes[0], home = homes.filter((row) => row.unitId);
  // Someone living elsewhere now isn't listed, but what they still owe here is.
  const left = !found?.unitId && rents[0];
  const owing = rents.filter((row) => !["paid", "ended"].includes(rentState(row).id)), overdue = owing.filter((row) => rentState(row).id === "overdue"), next = owing.find((row) => rentState(row).id !== "overdue");
  const shownRent = allRent ? [...rents].reverse() : [...overdue, ...owing.filter((row) => !overdue.includes(row))].slice(0, KEEP);
  const mine = (payments.data ?? []).filter((row) => row.tenantId === id).sort((a, b) => String(b.paymentDate).localeCompare(String(a.paymentDate)));
  const requests = (repairs.data ?? []).filter((row) => row.requestedBy === id).sort((a, b) => Number(isOpenRepair(b)) - Number(isOpenRepair(a)) || String(b.createdAt).localeCompare(String(a.createdAt)));
  const leaseOf = (place: TenantRow) => renewals.data?.leases.find((row) => row.unitNumber === place.unitNumber && row.propertyName === place.propertyName && row.tenantName === place.name);
  const state: { tone: Tone; label: string } | undefined = homes.length ? [...homes].map((row) => standing(row, rent.data ?? [])).sort((a, b) => b.owed - a.owed)[0] : undefined, name = found?.name ?? (left ? left.tenantName : "Tenant");
  const canLet = !!found && user?.role === "property_manager" && access.can("leases");
  const canPay = access.can("record_money") && !!(found?.unitId || owing.length);

  return (
    <div className="app-container">
      <Header title={name} subtitle={home.length ? home.map((row) => `${row.propertyName}, ${unitName(row.unitNumber)}`).join(" · ") : left ? "Moved out" : found ? "No unit yet" : undefined} showBack action={canPay && <span className="hidden sm:block"><Button onClick={() => setPaying(overdue[0] ?? "choose")}><Plus aria-hidden />Record payment</Button></span>} />
      <Page>
        {tenants.isLoading || tenants.isError || (!found && seesRent && (rent.isLoading || rent.isError)) ? <Section flush><Loaded queries={seesRent ? [tenants, rent] : [tenants]} what="this tenant" rows={5}>{null}</Loaded></Section>
          : !found && !left ? <Section flush><Empty icon={SearchX} title="Tenant not found" action={<Button asChild variant="outline"><Link href="/tenants">See all tenants</Link></Button>}>They may have moved out, or live at a property you can't open.</Empty></Section> : <>
          <div className="grid items-start gap-6 lg:grid-cols-2">
            {seesRent && <Section title="Balance" action={state && <Status tone={state.tone}>{state.label}</Status>}><Loaded queries={[rent]} what="the balance" rows={2}>
              <p className="text-[28px] font-bold tabular-nums leading-tight">{money(total(overdue, (row) => row.remaining))}</p><p className="text-sm text-muted-foreground">{overdue.length ? `overdue across ${count(overdue.length, "rent")}` : "overdue"}</p>
              <Facts className="mt-3 border-t" items={[next ? ["Next rent", `${money(next.remaining)} on ${showDate(next.dueDate)}`] : ["Next rent", "None scheduled"], ["Paid so far", money(total(rents, (row) => row.paid))], total(rents, (row) => row.pending) > 0 && ["Waiting to be checked", money(total(rents, (row) => row.pending))]]} />
              {canPay && <Button className="mt-3 w-full sm:hidden" onClick={() => setPaying(overdue[0] ?? "choose")}>Record payment</Button>}
            </Loaded></Section>}
            <div className="space-y-6">
              {found && <Section title="Contact"><div className="flex flex-wrap gap-2">{found.phone && <Button asChild variant="outline"><a href={phoneHref(found.phone)}><Phone aria-hidden />Call</a></Button>}<Button asChild variant="outline"><a href={`mailto:${found.email}`}><Mail aria-hidden />Email</a></Button></div>
                <Facts className="mt-3 border-t" items={[["Phone", found.phone ? showPhone(found.phone) : "Not given"], ["Email", <span className="break-all">{found.email}</span>]]} /></Section>}
              {home.map((found) => { const lease = leaseOf(found); return <Section key={found.unitId} title={home.length > 1 ? `Lease, ${unitName(found.unitNumber)}` : "Lease"} action={lease && (lease.renewal && ["pending", "approved"].includes(lease.renewal.status) ? <TextLink href={`/renewals/${lease.renewal.id}`}>View renewal</TextLink> : access.can("leases") && <TextLink href={`/renewals/new/${lease.leaseId}`}>Renew</TextLink>)}>
                <Facts className="-my-2.5" items={[["Unit", <Link className="text-primary underline-offset-4 hover:underline" href={`/properties/${found.propertyId}`}>{found.propertyName}, {found.unitNumber}</Link>], ["Rent", rentText(found.rentAmount, found.rentFrequency)], ["Started", found.leaseStart ? showDate(found.leaseStart) : "—"], ["Ends", found.leaseEnd ? `${showDate(found.leaseEnd)}${lease && lease.daysLeft >= 0 && lease.daysLeft <= 90 ? `, in ${count(lease.daysLeft, "day")}` : ""}` : "No end date"], lease?.depositAmount ? ["Deposit", money(lease.depositAmount)] : null]} /></Section>; })}
              {canLet && (home.length ? <Button asChild variant="outline"><Link href={`/tenants/${id}/unit`}><Plus aria-hidden />Add another unit</Link></Button>
                : <Section title="Lease"><p className="mb-3 text-sm text-muted-foreground">{left ? "They don't live in one of your units now." : "They don't have a unit yet."}</p><Button asChild variant="outline"><Link href={`/tenants/${id}/unit`}><Plus aria-hidden />Give them a unit</Link></Button></Section>)}
            </div>
          </div>
          {seesRent && <Section flush title={allRent ? "All rent" : "Rent to pay"} action={rents.length > shownRent.length || allRent ? <Button variant="ghost" size="sm" onClick={() => setAllRent(!allRent)}>{allRent ? "Show unpaid only" : "Show all"}</Button> : undefined}><Loaded queries={[rent]} what="rent">{shownRent.length ? <RentRows rows={shownRent} onRecord={setPaying} showWho={false} /> : <Empty icon={rents.length ? undefined : Wallet} title={rents.length ? "All rent is paid" : "No rent set up yet"} />}</Loaded></Section>}
          {seesPayments && <Section flush title="Payment history" action={mine.length > KEEP ? <Button variant="ghost" size="sm" onClick={() => setAllPaid(!allPaid)}>{allPaid ? "Show fewer" : `Show all ${mine.length}`}</Button> : undefined}><Loaded queries={[payments]} what="payments">{mine.length ? <PaymentRecords rows={allPaid ? mine : mine.slice(0, KEEP)} showWho={false} /> : <Empty icon={ReceiptText} title="No payments yet" />}</Loaded></Section>}
          {seesRepairs && <Section flush title="Repair requests"><Loaded queries={[repairs]} what="repair requests">{requests.length ? <ul className="divide-y">{requests.map((row) => <li key={row.id}><LinkRow href={`/maintenance/${row.id}`}><div className="flex flex-wrap items-center justify-between gap-2"><div className="min-w-0"><p className="break-words font-medium">{row.title}</p><p className="text-sm text-muted-foreground">{isOpenRepair(row) ? (ageText(row.createdAt) === "today" ? "Reported today" : `Waiting ${ageText(row.createdAt)}`) : `Reported ${showDate(row.createdAt)}`}</p></div><span className="flex gap-1.5">{isOpenRepair(row) && <Status tone={PRIORITY[row.priority].tone}>{PRIORITY[row.priority].label}</Status>}<Status tone={REPAIR_STATUS[row.status].tone}>{REPAIR_STATUS[row.status].label}</Status></span></div></LinkRow></li>)}</ul> : <Empty icon={Wrench} title="No repair requests" />}</Loaded></Section>}
        </>}
      </Page>
      <RecordPayment target={paying} tenantId={id} onClose={() => setPaying(null)} />
    </div>
  );
}
