import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { RentTerms, termsReady, type Terms } from "@/components/app/rent-terms";
import { Field, Loaded, LoadError, MoneyInput, Section, selectClass } from "@/components/app/ui";
import { Input } from "@/components/ui/input";
import { money, showDate } from "@/lib/format";
import { useAuth } from "@/hooks/use-auth";
import { useProperties, type HeldUnit } from "@/lib/records";
import { buildSchedule, fromKobo, toKobo } from "@shared/rent";
import { unitName } from "@shared/places";

const NO_TERMS: Terms = { frequency: "annual", rent: "", custom: [{ dueDate: "", amount: "" }] };

/** Choosing an empty unit and agreeing its lease. Used for new tenants and for ones already here. */
export function useUnitLease({ propertyId: property = "", unitId: chosen = "", required = false }: { propertyId?: string; unitId?: string; required?: boolean }) {
  const { user } = useAuth(), properties = useProperties();
  // A company lets the units it manages, so its landlords choose from the rest.
  const mine = (properties.data ?? []).filter((row) => user?.role !== "landlord" || !row.managerId);
  const [propertyId, setProperty] = useState(property), [unitId, setUnit] = useState(chosen), [terms, setTerms] = useState(NO_TERMS);
  const [start, setStart] = useState(""), [end, setEnd] = useState(""), [deposit, setDeposit] = useState("");
  const units = useQuery<HeldUnit[]>({ queryKey: ["/api/properties", propertyId, "units"], enabled: !!propertyId });
  const held = (units.data ?? []).some((unit) => unit.held);
  const empty = (units.data ?? []).filter((unit) => unit.status === "vacant" && unit.rentalType === "tenancy" && !unit.held), unit = empty.find((row) => row.id === unitId);
  const custom = terms.frequency === "custom";

  let preview: ReturnType<typeof buildSchedule> = [], problem = "";
  if (unit && start && end && end >= start && termsReady(terms)) try { preview = buildSchedule({ frequency: terms.frequency, start, end, amount: terms.rent || "0", custom: terms.custom }); } catch (error) { problem = error instanceof Error ? error.message : "Check the dates and amounts."; }
  const wrong = {
    property: required && !propertyId && "Choose the property.",
    unit: required && !!propertyId && !unit && "Choose an empty unit.",
    start: !!unit && !start && "Choose when the lease starts.",
    end: !!unit && (end && start && end < start ? "The end must be after the start." : !end && terms.frequency !== "monthly" && "Choose when the lease ends, so the rent dates can be worked out."),
  };
  const reset = () => { setTerms(NO_TERMS); setUnit(""); setStart(""); setEnd(""); setDeposit(""); };

  return {
    unit, start, end, deposit, terms, reset,
    propertyName: properties.data?.find((row) => row.id === propertyId)?.name ?? "",
    /** The full agreed rent: the sum of any agreed instalments. */
    rent: custom ? fromKobo(terms.custom.reduce((sum, row) => sum + toKobo(row.amount || "0"), BigInt(0))) : terms.rent,
    ready: !Object.values(wrong).some(Boolean) && !problem && (!unit || termsReady(terms)),
    // For agreed instalments the server adds up the total itself.
    rentBody: { rentFrequency: terms.frequency, rentAmount: custom ? terms.custom[0].amount : terms.rent, instalments: custom ? terms.custom : undefined, depositAmount: deposit || undefined },
    fields: (tried: boolean) => <>
      <Section title={required ? "Which unit" : "Their unit"} note={required ? undefined : "Choose it now to set up their lease and rent dates."}><Loaded queries={[properties]} what="your properties" rows={2}><div className="grid gap-5 sm:grid-cols-2">
        <Field label="Property" optional={!required} error={tried && wrong.property}>{(props) => <select {...props} className={selectClass} value={propertyId} onChange={(event) => { setProperty(event.target.value); setUnit(""); }}><option value="">{required ? "Choose…" : "None yet"}</option>{mine.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select>}</Field>
        {propertyId && !units.isError && <Field label="Empty unit" error={tried && !!empty.length && wrong.unit} hint={units.data && !empty.length ? held ? "The empty units here are being held for people you're checking." : "No empty units for long-term lets in this property." : unit ? `Usual rent ${money(unit.rentAmount)}` : undefined}>{(props) => <select {...props} className={selectClass} disabled={!empty.length} value={unit?.id ?? ""} onChange={(event) => setUnit(event.target.value)}><option value="">{units.isLoading ? "Loading…" : "Choose…"}</option>{empty.map((row) => <option key={row.id} value={row.id}>{unitName(row.unitNumber, true)}</option>)}</select>}</Field>}
      </div>{units.isError && <LoadError queries={[units]} what="the units" />}</Loaded></Section>
      {unit && <Section title="Lease and rent"><div className="space-y-5">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Lease starts" error={tried && wrong.start}>{(props) => <Input {...props} type="date" value={start} onChange={(event) => setStart(event.target.value)} />}</Field>
          <Field label="Lease ends" optional={terms.frequency === "monthly"} error={(tried || (!!start && !!end && end < start)) && wrong.end}>{(props) => <Input {...props} type="date" min={start || undefined} value={end} onChange={(event) => setEnd(event.target.value)} />}</Field>
        </div>
        <RentTerms value={terms} onChange={setTerms} tried={tried} min={start || undefined} max={end || undefined} />
        <div className="grid gap-5 sm:grid-cols-2"><Field label="Refundable deposit" optional>{(props) => <MoneyInput {...props} value={deposit} onChange={setDeposit} />}</Field></div>
        {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
        {preview.length > 0 && <div className="rounded-lg bg-slate-100 p-3 text-sm"><p className="font-semibold">Rent will be due</p>
          <dl className="mt-1">{preview.slice(0, 6).map((row) => <div key={row.dueDate} className="flex justify-between gap-4 py-0.5"><dt>{showDate(row.dueDate)}</dt><dd className="tabular-nums">{money(row.amount)}</dd></div>)}</dl>{preview.length > 6 && <p className="mt-1 text-muted-foreground">and {preview.length - 6} more</p>}</div>}
      </div></Section>}
    </>,
  };
}
