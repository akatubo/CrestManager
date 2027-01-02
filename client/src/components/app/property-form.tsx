import { useId, type ReactNode } from "react";
import { Field, Section, selectClass } from "@/components/app/ui";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { BUILDING_TYPES, CITIES, FACILITIES, FIRST_YEAR, isPhone, lastYear, MAX_FLOORS, STATES, stateLabel, type Facility, type State } from "@shared/places";
import type { Property } from "@shared/schema";

/** The details of a property, used when adding one and when editing it. */

// Suggestions only. Any area can be typed.
const AREAS: Partial<Record<State, string[]>> = {
  Lagos: ["Ajah", "Apapa", "Festac", "Gbagada", "Ikeja GRA", "Ikoyi", "Lagos Island", "Lekki Phase 1", "Magodo", "Maryland", "Ogudu", "Surulere", "Victoria Island", "Yaba"],
  FCT: ["Asokoro", "Garki", "Gwarinpa", "Guzape", "Jabi", "Katampe", "Lokogoma", "Maitama", "Utako", "Wuse 2"],
  Oyo: ["Agodi GRA", "Akobo", "Bodija", "Iyaganku GRA", "Jericho", "Oluyole", "Ring Road"],
  Rivers: ["Ada George", "GRA Phase 2", "Peter Odili", "Rumuola", "Trans Amadi", "Woji"],
};

export type PropertyDraft = {
  name: string; state: string; city: string; region: string; address: string; landmark: string; buildingType: string; floors: string; yearBuilt: string; description: string;
  facilities: Facility[]; caretakerName: string; caretakerPhone: string; status: string;
};
export const draftOf = (from?: Property): PropertyDraft => ({
  name: from?.name ?? "", state: from?.state ?? "", city: from?.city ?? "", region: from?.region ?? "", address: from?.address ?? "", landmark: from?.landmark ?? "",
  buildingType: from?.buildingType ?? "", floors: String(from?.floors ?? ""), yearBuilt: String(from?.yearBuilt ?? ""), description: from?.description ?? "",
  facilities: from?.facilities ?? [], caretakerName: from?.caretakerName ?? "", caretakerPhone: from?.caretakerPhone ?? "", status: from?.status ?? "active",
});

const between = (text: string, min: number, max: number) => !text.trim() || (/^\d+$/.test(text.trim()) && Number(text) >= min && Number(text) <= max);
export type Problems = Partial<Record<keyof PropertyDraft, string | false>>;
export const problemsWith = (draft: PropertyDraft): Problems => ({
  name: !draft.name.trim() && "Enter a name.",
  state: !draft.state && "Choose the state.",
  city: !draft.city.trim() && "Enter the city or town.",
  address: !draft.address.trim() && "Enter the street address.",
  floors: !between(draft.floors, 1, MAX_FLOORS) && `Enter a number from 1 to ${MAX_FLOORS}, or leave it empty.`,
  yearBuilt: !between(draft.yearBuilt, FIRST_YEAR, lastYear()) && "Enter the year as four digits, such as 2012, or leave it empty.",
  caretakerPhone: !!draft.caretakerPhone.trim() && !isPhone(draft.caretakerPhone) && "Enter a full phone number, such as 0803 000 0000.",
});

const grid = "grid gap-5 grid-cols-[repeat(auto-fit,minmax(min(100%,210px),1fr))]";

/** `boxed` puts each group in its own panel, for a full page. */
export function PropertyFields({ draft, onChange, problems, boxed, top, photos }: { draft: PropertyDraft; onChange: (draft: PropertyDraft) => void; problems: Problems; boxed?: boolean; /** Goes above the name. */ top?: ReactNode; photos?: ReactNode }) {
  const lists = useId(), state = draft.state as State | "";
  const set = (part: Partial<PropertyDraft>) => onChange({ ...draft, ...part });
  const text = (key: keyof PropertyDraft, max: number, more: React.ComponentProps<typeof Input> = {}) => (props: object) =>
    <Input {...props} {...more} maxLength={max} autoComplete="off" value={draft[key] as string} onChange={(event) => set({ [key]: event.target.value })} />;
  const Group = boxed ? Section : PlainGroup;
  return <>
    <Group title="The property"><div className="space-y-5">
      {top}
      <div className={grid}>
        <Field label="Name" error={problems.name}>{text("name", 200, { placeholder: "For example, Palm Court" })}</Field>
        <Field label="Status">{(props) => <select {...props} className={selectClass} value={draft.status} onChange={(event) => set({ status: event.target.value })}><option value="active">Active</option><option value="inactive">Not active</option><option value="under_maintenance">Under maintenance</option></select>}</Field>
      </div>
    </div></Group>

    <Group title="Where it is"><div className="space-y-5">
      <div className={grid}>
        <Field label="State" error={problems.state}>{(props) => <select {...props} className={selectClass} value={draft.state} onChange={(event) => set({ state: event.target.value })}><option value="">Choose a state</option>{STATES.map((name) => <option key={name} value={name}>{stateLabel(name)}</option>)}</select>}</Field>
        <Field label="City or town" error={problems.city}>{text("city", 100, { list: `${lists}-cities` })}</Field>
      </div>
      <datalist id={`${lists}-cities`}>{state && CITIES[state].map((city) => <option key={city} value={city} />)}</datalist>
      <Field label="Street address" error={problems.address}>{text("address", 500, { placeholder: "For example, 14 Awolowo Avenue" })}</Field>
      <div className={grid}>
        <Field label="Area or estate" optional>{text("region", 100, { list: `${lists}-areas` })}</Field>
        <Field label="Nearest landmark" optional>{text("landmark", 200, { placeholder: "For example, opposite the post office" })}</Field>
      </div>
      <datalist id={`${lists}-areas`}>{state && AREAS[state]?.map((area) => <option key={area} value={area} />)}</datalist>
    </div></Group>

    <Group title="The building" note="All optional. You can add these later."><div className="space-y-5">
      <div className="grid gap-5 grid-cols-2 sm:grid-cols-[1.4fr_1fr_1fr]">
        <div className="col-span-2 sm:col-span-1"><Field label="Type">{(props) => <select {...props} className={selectClass} value={draft.buildingType} onChange={(event) => set({ buildingType: event.target.value })}><option value="">Not set</option>{Object.entries(BUILDING_TYPES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>}</Field></div>
        <Field label="Floors" error={problems.floors}>{text("floors", 3, { inputMode: "numeric" })}</Field>
        <Field label="Year built" error={problems.yearBuilt}>{text("yearBuilt", 4, { inputMode: "numeric" })}</Field>
      </div>
      <fieldset><legend className="mb-1.5 text-sm font-medium">What it has</legend><div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {(Object.keys(FACILITIES) as Facility[]).map((id) => { const on = draft.facilities.includes(id); return (
          <label key={id} className={cn("flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border px-3 text-sm transition-colors focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2", on ? "border-primary bg-brand-50 font-medium" : "hover:bg-slate-50")}>
            <input type="checkbox" className="h-5 w-5 shrink-0 accent-primary focus-visible:outline-none" checked={on} onChange={() => set({ facilities: on ? draft.facilities.filter((other) => other !== id) : [...draft.facilities, id] })} />{FACILITIES[id]}</label>); })}
      </div></fieldset>
      <Field label="Description">{(props) => <Textarea {...props} rows={3} maxLength={5000} value={draft.description} onChange={(event) => set({ description: event.target.value })} />}</Field>
      {photos}
    </div></Group>

    <Group title="Caretaker" note="Someone at the property to call. Tenants there can see this."><div className={grid}>
      <Field label="Caretaker's name" optional>{text("caretakerName", 200)}</Field>
      <Field label="Caretaker's phone" optional error={problems.caretakerPhone}>{text("caretakerPhone", 20, { type: "tel", inputMode: "tel" })}</Field>
    </div></Group>
  </>;
}

const PlainGroup = ({ title, note, children }: { title?: ReactNode; note?: ReactNode; children: ReactNode }) => (
  <fieldset className="border-t pt-5 first:border-t-0 first:pt-0"><legend className="float-left mb-4 w-full"><span className="block text-[17px] font-bold">{title}</span>{note && <span className="block text-sm text-muted-foreground">{note}</span>}</legend><div className="clear-both">{children}</div></fieldset>
);
