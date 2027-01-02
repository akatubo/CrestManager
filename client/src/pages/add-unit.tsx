import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useLocation, useSearch } from "wouter";
import { Field, Loaded, MoneyInput, Page, SaveError, Section, selectClass } from "@/components/app/ui";
import { Header } from "@/components/layout/header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { showFirstProblem } from "@/lib/forms";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useProperties } from "@/lib/records";
import { unitName } from "@shared/places";

const LET_AS: Record<string, string> = { hotel: "hotel", shortlet_apartment: "shortlet" };

export default function AddUnit() {
  const [, go] = useLocation(), { toast } = useToast(), properties = useProperties();
  const asked = new URLSearchParams(useSearch()).get("property") ?? "";
  const [value, setValue] = useState({ propertyId: asked, rentalType: "", unitNumber: "", floor: "", type: "apartment", rentAmount: "" }), [tried, setTried] = useState(false);
  const set = (part: Partial<typeof value>) => setValue({ ...value, ...part });
  const list = properties.data ?? [], property = list.find((row) => row.id === value.propertyId) ?? (list.length === 1 ? list[0] : undefined);
  // Follows the property until someone chooses otherwise.
  const rentalType = value.rentalType || LET_AS[property?.propertyType ?? ""] || "tenancy";
  const save = useMutation({
    mutationFn: () => apiRequest("POST", `/api/properties/${property!.id}/units`, { ...value, propertyId: property!.id, rentalType, unitNumber: value.unitNumber.trim(), floor: value.floor.trim() }),
    onSuccess: () => { queryClient.invalidateQueries(); toast({ title: `${unitName(value.unitNumber.trim(), true)} added` }); go(`/properties/${property!.id}`, { replace: true }); },
  });
  const ready = !!property && !!value.unitNumber.trim() && Number(value.rentAmount) > 0;
  return (
    <div className="app-container">
      <Header title="Add a unit" subtitle={property?.name} showBack />
      <Page className="max-w-2xl"><Section><Loaded queries={[properties]} what="your properties">
        <form noValidate className="space-y-5" onSubmit={(event) => { event.preventDefault(); setTried(true); if (ready) save.mutate(); else showFirstProblem(event); }}>
          <Field label="Property" error={tried && !property && "Choose a property."}>{(props) => <select {...props} className={selectClass} value={property?.id ?? ""} onChange={(event) => set({ propertyId: event.target.value, rentalType: "" })}><option value="" disabled>Choose…</option>{list.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select>}</Field>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Unit number or name" error={tried && !value.unitNumber.trim() && "Enter a number or name."}>{(props) => <Input {...props} maxLength={100} placeholder="For example, A3" value={value.unitNumber} onChange={(event) => set({ unitNumber: event.target.value })} />}</Field>
            <Field label="Floor" optional>{(props) => <Input {...props} maxLength={100} placeholder="For example, Ground floor" value={value.floor} onChange={(event) => set({ floor: event.target.value })} />}</Field>
            <Field label="Kind of unit">{(props) => <select {...props} className={selectClass} value={value.type} onChange={(event) => set({ type: event.target.value })}><option value="apartment">Apartment</option><option value="room">Room</option><option value="house">House</option></select>}</Field>
            <Field label="Let as">{(props) => <select {...props} className={selectClass} value={rentalType} onChange={(event) => set({ rentalType: event.target.value })}><option value="tenancy">Long-term let</option><option value="shortlet">Shortlet</option><option value="hotel">Hotel</option></select>}</Field>
          </div>
          <Field label={rentalType === "tenancy" ? "Usual rent" : "Usual price per night"} hint={rentalType === "tenancy" ? "What you normally ask, for a year or whichever period you use. Each lease sets its own rent and how often it is paid." : undefined} error={tried && !(Number(value.rentAmount) > 0) && "Enter an amount."}>{(props) => <MoneyInput {...props} value={value.rentAmount} onChange={(rentAmount) => set({ rentAmount })} />}</Field>
          <p className="text-sm text-muted-foreground">The unit starts empty. {rentalType === "tenancy" ? "It shows as let once you add a tenant." : rentalType === "shortlet" ? "Set its cleaning fee and rules in Shortlets." : "Hotel rooms are counted from the hotel's daily figures."}</p>
          <SaveError error={save.error} />
          <Button type="submit" className="w-full sm:w-auto" disabled={save.isPending}>{save.isPending ? "Adding…" : "Add unit"}</Button>
        </form>
      </Loaded></Section></Page>
    </div>
  );
}
