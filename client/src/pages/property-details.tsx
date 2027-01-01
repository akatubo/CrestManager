import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useParams } from "wouter";
import { Building2, DoorOpen, MapPin, Pencil, Plus, ReceiptText, SearchX, Wrench } from "lucide-react";
import { Photos } from "@/components/app/photos";
import { Confirm, Empty, Facts, Field, LinkRow, Loaded, Page, Panel, SaveError, Section, Status, TextLink, selectClass, type Tone } from "@/components/app/ui";
import { Header } from "@/components/layout/header";
import { PaymentRecords, usePaymentNames } from "@/components/payments/payment-records";
import { Button } from "@/components/ui/button";
import { PhotoPicker } from "@/components/ui/file-upload";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useAccess, useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { opens } from "@/lib/access";
import { ageText, count, money, rentText, showDate } from "@/lib/format";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { byUrgency, isOpenRepair, PRIORITY, rentState, REPAIR_STATUS, stillOwed, total, useRent, useRepairs, useTenants, type PaymentRow, type HeldUnit } from "@/lib/records";
import { uploadPhoto } from "@/lib/upload-photo";
import { kindOf } from "@/pages/properties";
import type { Property, Unit } from "@shared/schema";

const LET_AS = { tenancy: "Long-term tenant", shortlet: "Shortlet", hotel: "Hotel" } as const;
const UNIT: Record<Unit["status"], { label: string; tone: Tone }> = { occupied: { label: "Let", tone: "good" }, vacant: { label: "Empty", tone: "quiet" }, reserved: { label: "Reserved", tone: "due" } };

function EditProperty({ property, open, onClose }: { property: Property; open: boolean; onClose: () => void }) {
  const { toast } = useToast();
  const [draft, setDraft] = useState({ name: "", address: "", region: "", description: "", status: "active" }), [tried, setTried] = useState(false);
  const save = useMutation({ mutationFn: () => apiRequest("PATCH", `/api/properties/${property.id}`, draft), onSuccess: () => { queryClient.invalidateQueries(); toast({ title: "Property saved" }); onClose(); } });
  useEffect(() => { if (open) { setDraft({ name: property.name, address: property.address, region: property.region, description: property.description ?? "", status: property.status }); setTried(false); save.reset(); } }, [open]);
  const missing = (key: "name" | "address" | "region", text: string) => tried && !draft[key].trim() && text;
  return (
    <Panel open={open} onClose={() => !save.isPending && onClose()} title="Edit property" footer={<><Button variant="outline" disabled={save.isPending} onClick={onClose}>Cancel</Button><Button type="submit" form="edit-property" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save"}</Button></>}>
      <form id="edit-property" noValidate className="space-y-5" onSubmit={(event) => { event.preventDefault(); setTried(true); if (draft.name.trim() && draft.address.trim() && draft.region.trim()) save.mutate(); }}>
        <Field label="Name" error={missing("name", "Enter a name.")}>{(props) => <Input {...props} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />}</Field>
        <Field label="Address" error={missing("address", "Enter the address.")}>{(props) => <Input {...props} value={draft.address} onChange={(event) => setDraft({ ...draft, address: event.target.value })} />}</Field>
        <Field label="Region" error={missing("region", "Enter the region.")}>{(props) => <Input {...props} value={draft.region} onChange={(event) => setDraft({ ...draft, region: event.target.value })} />}</Field>
        <Field label="Status">{(props) => <select {...props} className={selectClass} value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value })}><option value="active">Active</option><option value="inactive">Not active</option><option value="under_maintenance">Under maintenance</option></select>}</Field>
        <Field label="Description" optional>{(props) => <Textarea {...props} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} />}</Field>
        <SaveError error={save.error} />
      </form>
    </Panel>
  );
}

function PropertyPhotos({ property, canEdit }: { property: Property; canEdit: boolean }) {
  const { toast } = useToast();
  const [removing, setRemoving] = useState<string | null>(null);
  const urls = property.photoUrls ?? [];
  const save = useMutation({
    mutationFn: async (change: { add: File[] } | { remove: string }) => {
      const next = "add" in change ? [...urls, ...await Promise.all(change.add.map(uploadPhoto))] : urls.filter((url) => url !== change.remove);
      await apiRequest("PATCH", `/api/properties/${property.id}`, { photoUrls: next });
    },
    onSuccess: async (_, change) => { await queryClient.invalidateQueries({ queryKey: ["/api/properties"] }); toast({ title: "add" in change ? "Photos added" : "Photo removed" }); setRemoving(null); },
  });
  if (!urls.length && !canEdit) return null;
  return (
    <Section title="Photos"><div className="space-y-4">
      {urls.length > 0 && <Photos urls={urls} of={property.name} onRemove={canEdit ? setRemoving : undefined} />}
      {canEdit && (urls.length < 10 ? <PhotoPicker files={[]} onChange={(files) => save.mutate({ add: files })} max={10 - urls.length} disabled={save.isPending} /> : <p className="text-sm text-muted-foreground">That's the most photos a property can have. Remove one to add another.</p>)}
      {save.isPending && !removing && <p role="status" className="text-sm text-muted-foreground">Uploading…</p>}{!removing && <SaveError error={save.error} />}
      <Confirm question={removing ? { title: "Remove this photo?", body: `It is taken off ${property.name} for everyone.`, confirm: "Remove photo", danger: true } : null} pending={save.isPending} error={save.error} onClose={() => { setRemoving(null); save.reset(); }} run={() => removing && save.mutate({ remove: removing })} />
    </div></Section>
  );
}

export default function PropertyDetails() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth(), { toast } = useToast();
  const access = useAccess(), seesRent = opens(access, "/rent-schedule"), seesRepairs = opens(access, "/maintenance"), seesPayments = access.can("record_money", "confirm_money") || access.sees("rent");
  const owner = user?.role === "property_manager" || user?.role === "landlord", canEdit = !access.team && owner, canUnits = access.can("units") && owner, canLet = user?.role === "property_manager" && access.can("leases");
  const property = useQuery<Property>({ queryKey: ["/api/properties", id] }), units = useQuery<HeldUnit[]>({ queryKey: ["/api/properties", id, "units"] }), contact = useQuery<{ name: string | null }>({ queryKey: ["/api/properties", id, "contact"] });
  const tenants = useTenants(), rent = useRent(), repairs = useRepairs(), payments = useQuery<PaymentRow[]>({ queryKey: ["/api/payments"], enabled: seesPayments });
  const { propertyOf } = usePaymentNames();
  const [editing, setEditing] = useState(false), [letting, setLetting] = useState<Unit | null>(null), [letAs, setLetAs] = useState<Unit["rentalType"]>("tenancy");
  const change = useMutation({ mutationFn: (unit: Unit) => apiRequest("PATCH", `/api/units/${unit.id}`, { rentalType: letAs }), onSuccess: () => { queryClient.invalidateQueries(); toast({ title: "Unit saved" }); setLetting(null); } });

  const home = property.data, rows = units.data ?? [], let_ = rows.filter((unit) => unit.status === "occupied").length;
  const overdue = (rent.data ?? []).filter((row) => row.propertyId === id && rentState(row).id === "overdue"), owed = total(overdue, stillOwed);
  const open = (repairs.data ?? []).filter((row) => row.propertyId === id && isOpenRepair(row)).sort(byUrgency);
  const paid = (payments.data ?? []).filter((row) => propertyOf(row) === id).sort((a, b) => String(b.paymentDate).localeCompare(String(a.paymentDate)));
  const missing = property.isError && /404|not found/i.test(property.error instanceof Error ? property.error.message : "");

  return (
    <div className="app-container">
      <Header title={home?.name ?? "Property"} subtitle={home?.address} showBack action={canUnits && home && <span className="hidden sm:block"><Button asChild data-testid="button-add-unit"><Link href={`/add-unit?property=${id}`}><Plus aria-hidden />Add unit</Link></Button></span>} />
      <Page>{missing ? <Section flush><Empty icon={SearchX} title="Property not found" action={<Button asChild variant="outline"><Link href="/properties">See all properties</Link></Button>}>It may have been removed, or you may no longer look after it.</Empty></Section>
        : !home ? <Section flush><Loaded queries={[property]} what="this property" rows={5}><Empty icon={Building2} title="Property not found" /></Loaded></Section> : <>
        <div className="grid items-start gap-6 lg:grid-cols-[3fr_2fr]">
          <div className="min-w-0 space-y-6">
            <Section title={<>Units {units.data && <span className="font-normal tabular-nums text-muted-foreground">{rows.length}</span>}</>} flush action={canUnits && <span className="sm:hidden"><TextLink href={`/add-unit?property=${id}`}><Plus className="h-4 w-4" aria-hidden />Add unit</TextLink></span>}>
              <Loaded queries={[units]} what="units">{rows.length ? <ul className="divide-y">{rows.map((unit) => {
                const tenant = tenants.data?.find((row) => row.unitId === unit.id), behind = total(overdue.filter((row) => row.unitId === unit.id), stillOwed), state = unit.held ? { label: "Held for an applicant", tone: "due" as const } : UNIT[unit.status] ?? { label: unit.status, tone: "quiet" as const };
                return <li key={unit.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                  <div className="min-w-0 flex-1 basis-44"><p className="break-words font-semibold">Unit {unit.unitNumber}</p>
                    <p className="break-words text-sm text-muted-foreground">{tenant ? <><Link className="font-medium text-primary underline-offset-4 hover:underline" href={`/tenants/${tenant.id}`}>{tenant.name}</Link>{tenant.rentAmount && <> · {rentText(tenant.rentAmount, tenant.rentFrequency)}</>}{tenant.leaseEnd && ` · until ${showDate(tenant.leaseEnd)}`}</> : <>{LET_AS[unit.rentalType]} · usually {money(unit.rentAmount)}{unit.rentalType === "tenancy" ? "" : " per night"}</>}</p></div>
                  <span className="flex flex-wrap gap-1.5">{behind > 0 && <Status tone="bad"><span className="tabular-nums">{money(behind)} overdue</span></Status>}<Status tone={state.tone}>{state.label}</Status></span>
                  <div className="flex w-full flex-wrap gap-2 empty:hidden sm:w-auto">
                    {unit.held && canLet && <Button asChild size="sm" variant="outline"><Link href="/applicants">See applicants</Link></Button>}
                    {unit.status === "vacant" && unit.rentalType === "tenancy" && !unit.held && canLet && <Button asChild size="sm" variant="outline"><Link href={`/add-tenant?property=${id}&unit=${unit.id}`} aria-label={`Add a tenant to unit ${unit.unitNumber}`}>Add tenant</Link></Button>}
                    {unit.rentalType === "shortlet" && opens(access, "/shortlets") && <Button asChild size="sm" variant="outline"><Link href={`/shortlets/units/${unit.id}`}>Prices and calendars</Link></Button>}
                    {unit.rentalType === "hotel" && opens(access, "/hotels") && <Button asChild size="sm" variant="outline"><Link href={`/hotels/${id}`}>Hotel figures</Link></Button>}
                    {canUnits && !unit.currentTenantId && <Button size="sm" variant="ghost" aria-label={`Change how unit ${unit.unitNumber} is let`} onClick={() => { setLetAs(unit.rentalType); setLetting(unit); change.reset(); }}>Change use</Button>}
                  </div></li>;
              })}</ul> : home.propertyType === "hotel" ? <Empty icon={DoorOpen} title="No units needed">A hotel's rooms aren't added one by one. Its figures are kept under Hotels.</Empty> : <Empty icon={DoorOpen} title="No units yet" action={canUnits && <Button asChild variant="outline"><Link href={`/add-unit?property=${id}`}>Add a unit</Link></Button>}>Add each flat or house here, then give it a tenant.</Empty>}</Loaded>
            </Section>
            {seesRepairs && <Section title={<>Open repairs <span className="font-normal tabular-nums text-muted-foreground">{repairs.data ? open.length : ""}</span></>} flush action={<TextLink href="/maintenance">All repairs</TextLink>}><Loaded queries={[repairs]} what="repairs">{open.length ? <ul className="divide-y">{open.slice(0, 6).map((row) => <li key={row.id}><LinkRow href={`/maintenance/${row.id}`}><div className="flex flex-wrap items-center justify-between gap-2"><div className="min-w-0"><p className="break-words font-medium">{row.title}</p><p className="text-sm text-muted-foreground">{ageText(row.createdAt) === "today" ? "Reported today" : `Waiting ${ageText(row.createdAt)}`} · {row.assignedTo ? row.assigneeName ?? "Assigned" : "nobody assigned"}</p></div><span className="flex gap-1.5"><Status tone={PRIORITY[row.priority].tone}>{PRIORITY[row.priority].label}</Status><Status tone={REPAIR_STATUS[row.status].tone}>{REPAIR_STATUS[row.status].label}</Status></span></div></LinkRow></li>)}</ul> : <Empty icon={Wrench} title="Nothing to fix here" />}</Loaded></Section>}
            {seesPayments && home.propertyType !== "hotel" && <Section title="Recent rent payments" flush action={<TextLink href="/financials">All payments</TextLink>}><Loaded queries={[payments, rent]} what="payments">{paid.length ? <PaymentRecords rows={paid.slice(0, 5)} /> : <Empty icon={ReceiptText} title="No rent payments yet" />}</Loaded></Section>}
          </div>
          <div className="min-w-0 space-y-6">
            <Section title="At a glance" action={canEdit && <Button variant="ghost" size="sm" onClick={() => setEditing(true)}><Pencil aria-hidden />Edit</Button>}>
              <Facts className="-my-2.5" items={[
                units.data && rows.length > 0 && ["Let", `${let_} of ${count(rows.length, "unit")} (${Math.round((let_ / rows.length) * 100)}%)`],
                seesRent && home.propertyType !== "hotel" && ["Rent", !rent.data ? "—" : owed ? <span className="text-red-700">{money(owed)} overdue</span> : "Nothing overdue"],
                seesRepairs && ["Open repairs", repairs.data ? open.length : "—"], ["Kind", kindOf(home).label], ["Status", home.status === "active" ? "Active" : home.status === "inactive" ? "Not active" : "Under maintenance"], ["Region", home.region], !!contact.data?.name && ["Looked after by", contact.data.name],
              ]} />
              {home.description && <p className="mt-4 whitespace-pre-line break-words border-t pt-4 text-sm">{home.description}</p>}
              <div className="mt-4 flex flex-wrap gap-2 border-t pt-4"><Button asChild variant="outline"><a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(home.address)}`} target="_blank" rel="noopener noreferrer"><MapPin aria-hidden />Open in Maps</a></Button>
                {home.propertyType === "hotel" && owner && opens(access, "/hotels") && <Button asChild variant="outline"><Link href={`/hotels/${id}`}>Hotel figures and payouts</Link></Button>}</div>
            </Section>
            <PropertyPhotos property={home} canEdit={canEdit} />
          </div>
        </div>
        <EditProperty property={home} open={editing} onClose={() => setEditing(false)} />
        <Panel open={!!letting} onClose={() => !change.isPending && setLetting(null)} title={`How is unit ${letting?.unitNumber ?? ""} let?`} footer={<><Button variant="outline" disabled={change.isPending} onClick={() => setLetting(null)}>Cancel</Button><Button disabled={change.isPending || letAs === letting?.rentalType} onClick={() => letting && change.mutate(letting)}>{change.isPending ? "Saving…" : "Save"}</Button></>}>
          <fieldset className="space-y-2"><legend className="sr-only">How it is let</legend>{(Object.keys(LET_AS) as (keyof typeof LET_AS)[]).map((key) => <label key={key} className="flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border px-4 has-[:checked]:border-primary has-[:checked]:bg-brand-50"><input type="radio" name="let-as" className="h-5 w-5 accent-[var(--primary)]" checked={letAs === key} onChange={() => setLetAs(key)} />{LET_AS[key]}</label>)}</fieldset>
          <div className="mt-4"><SaveError error={change.error} /></div>
        </Panel>
      </>}</Page>
    </div>
  );
}
