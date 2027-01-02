import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useParams } from "wouter";
import { Building2, Check, DoorOpen, MapPin, Pencil, Plus, ReceiptText, SearchX, Wrench } from "lucide-react";
import { draftOf, problemsWith, PropertyFields } from "@/components/app/property-form";
import { Photos } from "@/components/app/photos";
import { Confirm, Empty, Facts, Field, LinkRow, Loaded, Page, Panel, SaveError, Section, Status, TextLink, type Tone } from "@/components/app/ui";
import { Header } from "@/components/layout/header";
import { PaymentRecords, usePaymentNames } from "@/components/payments/payment-records";
import { Button } from "@/components/ui/button";
import { PhotoPicker } from "@/components/ui/file-upload";
import { Input } from "@/components/ui/input";
import { useAccess, useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { opens } from "@/lib/access";
import { ageText, count, money, phoneHref, rentText, showDate, showPhone } from "@/lib/format";
import { showFirstProblem } from "@/lib/forms";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { byUrgency, isOpenRepair, PRIORITY, rentState, REPAIR_STATUS, stillOwed, total, useRent, useRepairs, useTenants, type PaymentRow, type HeldUnit } from "@/lib/records";
import { uploadPhoto } from "@/lib/upload-photo";
import { kindOf } from "@/pages/properties";
import type { Property, Unit } from "@shared/schema";
import { BUILDING_TYPES, FACILITIES, isPhone, placeOf, unitName } from "@shared/places";

const LET_AS = { tenancy: "Long-term tenant", shortlet: "Shortlet", hotel: "Hotel" } as const;
const UNIT: Record<Unit["status"], { label: string; tone: Tone }> = { occupied: { label: "Let", tone: "good" }, vacant: { label: "Empty", tone: "quiet" }, reserved: { label: "Reserved", tone: "due" } };

type Owner = { id: string; name: string; email: string; phone: string | null };

function EditProperty({ property, owner, open, onClose }: { property: Property; owner?: Owner; open: boolean; onClose: () => void }) {
  const { toast } = useToast();
  const [draft, setDraft] = useState(draftOf(property)), [phone, setPhone] = useState(""), [tried, setTried] = useState(false);
  const save = useMutation({ mutationFn: () => apiRequest("PATCH", `/api/properties/${property.id}`, { ...draft, ...(phone.trim() ? { ownerPhone: phone } : {}) }), onSuccess: () => { queryClient.invalidateQueries(); toast({ title: "Property saved" }); onClose(); } });
  useEffect(() => { if (open) { setDraft(draftOf(property)); setPhone(""); setTried(false); save.reset(); } }, [open]);
  const problems = problemsWith(draft), wrong = !!phone.trim() && !isPhone(phone) && "Enter a full phone number, such as 0803 000 0000.";
  return (
    <Panel open={open} onClose={() => !save.isPending && onClose()} title="Edit property" className="sm:w-[560px] sm:max-w-none" footer={<><Button variant="outline" disabled={save.isPending} onClick={onClose}>Cancel</Button><Button type="submit" form="edit-property" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save"}</Button></>}>
      <form id="edit-property" noValidate className="space-y-6" onSubmit={(event) => { event.preventDefault(); setTried(true); if (wrong || Object.values(problems).some(Boolean)) showFirstProblem(event); else save.mutate(); }}>
        <PropertyFields draft={draft} onChange={setDraft} problems={tried ? problems : {}} />
        {owner && <div className="border-t pt-5"><p className="text-[17px] font-bold">Owner</p><p className="mb-4 break-words text-sm text-muted-foreground">{owner.name}, {owner.email}. They change these in their own account.</p>
          {owner.phone ? null : <Field label="Owner's phone" optional error={tried && wrong} hint="Tenants never see this.">{(props) => <Input {...props} type="tel" inputMode="tel" maxLength={20} autoComplete="off" value={phone} onChange={(event) => setPhone(event.target.value)} />}</Field>}</div>}
        <SaveError error={save.error} />
      </form>
    </Panel>
  );
}

/** Where it is, what it is like and who to call. */
function About({ property, owner, onEdit }: { property: Property; owner?: Owner; onEdit?: () => void }) {
  const call = (name: string | null, phone: string | null) => <>{name}{phone && <a className="block text-primary underline-offset-4 hover:underline max-lg:py-2.5" href={phoneHref(phone)}>{showPhone(phone)}</a>}</>;
  const { facilities, state, city } = property;
  return (
    <Section title="About this property" action={onEdit && <Button variant="ghost" size="sm" onClick={onEdit}><Pencil aria-hidden />Edit</Button>}>
      {onEdit && (!state || !city) && <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-100 p-3 text-sm text-amber-800"><p className="min-w-0 flex-1 basis-44">Add the state and city so this property can be found by place.</p><Button size="sm" variant="outline" onClick={onEdit}>Add them</Button></div>}
      <Facts className="-my-2.5" items={[
        ["Address", placeOf(property)], !!property.landmark && ["Landmark", property.landmark], ["Kind", kindOf(property).label],
        !!property.buildingType && ["Building", BUILDING_TYPES[property.buildingType]], !!property.floors && ["Floors", property.floors], !!property.yearBuilt && ["Year built", property.yearBuilt],
        ["Status", property.status === "active" ? "Active" : property.status === "inactive" ? "Not active" : "Under maintenance"],
        !!(property.caretakerName || property.caretakerPhone) && ["Caretaker", call(property.caretakerName, property.caretakerPhone)],
        !!owner && ["Owner", <>{call(owner.name, owner.phone)}<a className="block break-all text-primary underline-offset-4 hover:underline max-lg:py-2.5" href={`mailto:${owner.email}`}>{owner.email}</a></>],
      ]} />
      {facilities.length > 0 && <div className="mt-4 border-t pt-4"><h3 className="text-sm font-semibold tracking-normal">What it has</h3><ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5 text-sm">{facilities.map((id) => <li key={id} className="flex items-center gap-1.5"><Check className="h-4 w-4 text-primary" aria-hidden />{FACILITIES[id]}</li>)}</ul></div>}
      {property.description && <p className="mt-4 whitespace-pre-line break-words border-t pt-4 text-sm">{property.description}</p>}
      <div className="mt-4 border-t pt-4"><Button asChild variant="outline"><a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${placeOf(property)}, Nigeria`)}`} target="_blank" rel="noopener noreferrer"><MapPin aria-hidden />Open in Maps</a></Button></div>
    </Section>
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
  const landlord = useQuery<Owner>({ queryKey: ["/api/properties", id, "owner"], enabled: user?.role === "property_manager" && access.can("message_landlords") });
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
      <Header title={home?.name ?? "Property"} subtitle={home && placeOf(home)} showBack action={canUnits && home && <span className="hidden sm:block"><Button asChild data-testid="button-add-unit"><Link href={`/add-unit?property=${id}`}><Plus aria-hidden />Add unit</Link></Button></span>} />
      <Page>{missing ? <Section flush><Empty icon={SearchX} title="Property not found" action={<Button asChild variant="outline"><Link href="/properties">See all properties</Link></Button>}>It may have been removed, or you may no longer look after it.</Empty></Section>
        : !home ? <Section flush><Loaded queries={[property]} what="this property" rows={5}><Empty icon={Building2} title="Property not found" /></Loaded></Section> : <>
        <div className="grid items-start gap-6 lg:grid-cols-[3fr_2fr]">
          <div className="min-w-0 space-y-6">
            <Section title={<>Units {units.data && <span className="font-normal tabular-nums text-muted-foreground">{rows.length}</span>}</>} flush action={canUnits && <span className="sm:hidden"><TextLink href={`/add-unit?property=${id}`}><Plus className="h-4 w-4" aria-hidden />Add unit</TextLink></span>}>
              <Loaded queries={[units]} what="units">{rows.length ? <ul className="divide-y">{rows.map((unit) => {
                const tenant = tenants.data?.find((row) => row.unitId === unit.id), behind = total(overdue.filter((row) => row.unitId === unit.id), stillOwed), state = unit.held ? { label: "Held for an applicant", tone: "due" as const } : UNIT[unit.status] ?? { label: unit.status, tone: "quiet" as const };
                return <li key={unit.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                  <div className="min-w-0 flex-1 basis-44"><p className="break-words font-semibold">{unitName(unit.unitNumber, true)}</p>
                    <p className="break-words text-sm text-muted-foreground">{tenant ? <><Link className="font-medium text-primary underline-offset-4 hover:underline" href={`/tenants/${tenant.id}`}>{tenant.name}</Link>{tenant.rentAmount && <> · {rentText(tenant.rentAmount, tenant.rentFrequency)}</>}{tenant.leaseEnd && ` · until ${showDate(tenant.leaseEnd)}`}</> : <>{LET_AS[unit.rentalType]} · usually {money(unit.rentAmount)}{unit.rentalType === "tenancy" ? "" : " per night"}</>}</p></div>
                  <span className="flex flex-wrap gap-1.5">{behind > 0 && <Status tone="bad"><span className="tabular-nums">{money(behind)} overdue</span></Status>}<Status tone={state.tone}>{state.label}</Status></span>
                  <div className="flex w-full flex-wrap gap-2 empty:hidden sm:w-auto">
                    {unit.held && canLet && <Button asChild size="sm" variant="outline"><Link href="/applicants">See applicants</Link></Button>}
                    {unit.status === "vacant" && unit.rentalType === "tenancy" && !unit.held && canLet && <Button asChild size="sm" variant="outline"><Link href={`/add-tenant?property=${id}&unit=${unit.id}`} aria-label={`Add a tenant to ${unitName(unit.unitNumber)}`}>Add tenant</Link></Button>}
                    {unit.rentalType === "shortlet" && opens(access, "/shortlets") && <Button asChild size="sm" variant="outline"><Link href={`/shortlets/units/${unit.id}`}>Prices and calendars</Link></Button>}
                    {unit.rentalType === "hotel" && opens(access, "/hotels") && <Button asChild size="sm" variant="outline"><Link href={`/hotels/${id}`}>Hotel figures</Link></Button>}
                    {canUnits && !unit.currentTenantId && <Button size="sm" variant="ghost" aria-label={`Change how ${unitName(unit.unitNumber)} is let`} onClick={() => { setLetAs(unit.rentalType); setLetting(unit); change.reset(); }}>Change use</Button>}
                  </div></li>;
              })}</ul> : home.propertyType === "hotel" ? <Empty icon={DoorOpen} title="No units needed">A hotel's rooms aren't added one by one. Its figures are kept under Hotels.</Empty> : <Empty icon={DoorOpen} title="No units yet" action={canUnits && <Button asChild variant="outline"><Link href={`/add-unit?property=${id}`}>Add a unit</Link></Button>}>Add each flat or house here, then give it a tenant.</Empty>}</Loaded>
            </Section>
            {seesRepairs && <Section title={<>Open repairs <span className="font-normal tabular-nums text-muted-foreground">{repairs.data ? open.length : ""}</span></>} flush action={<TextLink href="/maintenance">All repairs</TextLink>}><Loaded queries={[repairs]} what="repairs">{open.length ? <ul className="divide-y">{open.slice(0, 6).map((row) => <li key={row.id}><LinkRow href={`/maintenance/${row.id}`}><div className="flex flex-wrap items-center justify-between gap-2"><div className="min-w-0"><p className="break-words font-medium">{row.title}</p><p className="text-sm text-muted-foreground">{ageText(row.createdAt) === "today" ? "Reported today" : `Waiting ${ageText(row.createdAt)}`} · {row.assignedTo ? row.assigneeName ?? "Assigned" : "nobody assigned"}</p></div><span className="flex gap-1.5"><Status tone={PRIORITY[row.priority].tone}>{PRIORITY[row.priority].label}</Status><Status tone={REPAIR_STATUS[row.status].tone}>{REPAIR_STATUS[row.status].label}</Status></span></div></LinkRow></li>)}</ul> : <Empty icon={Wrench} title="Nothing to fix here" />}</Loaded></Section>}
            {seesPayments && home.propertyType !== "hotel" && <Section title="Recent rent payments" flush action={<TextLink href="/financials">All payments</TextLink>}><Loaded queries={[payments, rent]} what="payments">{paid.length ? <PaymentRecords rows={paid.slice(0, 5)} /> : <Empty icon={ReceiptText} title="No rent payments yet" />}</Loaded></Section>}
          </div>
          <div className="min-w-0 space-y-6">
            <Section title="At a glance">
              <Facts className="-my-2.5" items={[
                units.data && rows.length > 0 && ["Let", `${let_} of ${count(rows.length, "unit")} (${Math.round((let_ / rows.length) * 100)}%)`],
                seesRent && home.propertyType !== "hotel" && ["Rent", !rent.data ? "—" : owed ? <span className="text-red-700">{money(owed)} overdue</span> : "Nothing overdue"],
                seesRepairs && ["Open repairs", repairs.data ? open.length : "—"], !!contact.data?.name && ["Looked after by", contact.data.name],
              ]} />
              {home.propertyType === "hotel" && owner && opens(access, "/hotels") && <Button asChild variant="outline" className="mt-4"><Link href={`/hotels/${id}`}>Hotel figures and payouts</Link></Button>}
            </Section>
            <About property={home} owner={landlord.data} onEdit={canEdit ? () => setEditing(true) : undefined} />
            <PropertyPhotos property={home} canEdit={canEdit} />
          </div>
        </div>
        <EditProperty property={home} owner={landlord.data} open={editing} onClose={() => setEditing(false)} />
        <Panel open={!!letting} onClose={() => !change.isPending && setLetting(null)} title={`How is ${unitName(letting?.unitNumber)} let?`} footer={<><Button variant="outline" disabled={change.isPending} onClick={() => setLetting(null)}>Cancel</Button><Button disabled={change.isPending || letAs === letting?.rentalType} onClick={() => letting && change.mutate(letting)}>{change.isPending ? "Saving…" : "Save"}</Button></>}>
          <fieldset className="space-y-2"><legend className="sr-only">How it is let</legend>{(Object.keys(LET_AS) as (keyof typeof LET_AS)[]).map((key) => <label key={key} className="flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border px-4 has-[:checked]:border-primary has-[:checked]:bg-brand-50"><input type="radio" name="let-as" className="h-5 w-5 accent-[var(--primary)]" checked={letAs === key} onChange={() => setLetAs(key)} />{LET_AS[key]}</label>)}</fieldset>
          <div className="mt-4"><SaveError error={change.error} /></div>
        </Panel>
      </>}</Page>
    </div>
  );
}
