import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Link } from "wouter";
import { Hotel, House, KeyRound } from "lucide-react";
import { NewAccount } from "@/components/app/new-account";
import { Field, Page, SaveError, Section, selectClass } from "@/components/app/ui";
import { Header } from "@/components/layout/header";
import { Button } from "@/components/ui/button";
import { PhotoPicker } from "@/components/ui/file-upload";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/use-auth";
import { isEmail, showFirstProblem } from "@/lib/forms";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { uploadPhoto } from "@/lib/upload-photo";
import { cn } from "@/lib/utils";
import type { Property } from "@shared/schema";

const KINDS = [["tenancy_house", "Long-term lets", "Tenants on a lease", House], ["shortlet_apartment", "Shortlets", "Guests by the night", KeyRound], ["hotel", "Hotel", "Rooms run by a hotel", Hotel]] as const;
// Suggestions only. Any area or city can be typed.
const AREAS = ["Ajah", "Apapa", "Festac", "Gbagada", "Ikeja", "Ikoyi", "Lagos Island", "Lekki", "Maryland", "Surulere", "Victoria Island", "Yaba", "Abeokuta", "Abuja", "Benin City", "Calabar", "Enugu", "Ibadan", "Jos", "Kaduna", "Kano", "Port Harcourt", "Uyo", "Warri"];

export default function AddProperty() {
  const manager = useAuth().user?.role === "property_manager";
  const [value, setValue] = useState({ propertyType: "tenancy_house", name: "", address: "", region: "", status: "active", ownerEmail: "", ownerName: "" }), [photos, setPhotos] = useState<File[]>([]);
  const [tried, setTried] = useState(false), [added, setAdded] = useState<(Property & { ownerTemporaryPassword?: string; ownerInviteEmailSent: boolean }) | null>(null);
  const set = (part: Partial<typeof value>) => setValue({ ...value, ...part });
  const wrong = { name: !value.name.trim() && "Enter a name.", address: !value.address.trim() && "Enter the address.", region: !value.region.trim() && "Enter the area or city.", email: manager && !isEmail(value.ownerEmail) && "Enter the owner's full email address." };
  const save = useMutation({
    mutationFn: async () => {
      const photoUrls = await Promise.all(photos.map(uploadPhoto));
      const { ownerEmail, ownerName, ...property } = value;
      return (await apiRequest("POST", "/api/properties", { ...property, name: value.name.trim(), address: value.address.trim(), region: value.region.trim(), ...(manager ? { ownerEmail: ownerEmail.trim(), ownerName: ownerName.trim() || undefined } : {}), photoUrls })).json();
    },
    onSuccess: (result) => { queryClient.invalidateQueries(); setAdded(result); window.scrollTo(0, 0); },
  });
  if (added) return (
    <div className="app-container"><Header title="Property added" showBack /><Page className="max-w-2xl">
      <NewAccount title={`${added.name} has been added`} name={value.ownerName.trim() || "the owner"} email={value.ownerEmail.trim()} emailed={added.ownerInviteEmailSent} password={added.ownerTemporaryPassword}
        actions={<><Button asChild><Link href={`/add-unit?property=${added.id}`}>Add its units</Link></Button><Button asChild variant="outline"><Link href={`/properties/${added.id}`}>View property</Link></Button></>}>
        {added.ownerTemporaryPassword && <p className="text-sm text-muted-foreground">We made a landlord account for {value.ownerName.trim()}, and they can see this property.</p>}
      </NewAccount></Page></div>
  );
  return (
    <div className="app-container">
      <Header title="Add a property" showBack />
      <Page className="max-w-2xl"><form noValidate className="space-y-6" onSubmit={(event) => { event.preventDefault(); setTried(true); if (!Object.values(wrong).some(Boolean)) save.mutate(); else showFirstProblem(event); }}>
        <Section title="The property"><div className="space-y-5">
          <fieldset><legend className="mb-1.5 text-sm font-medium">How is it let?</legend><div className="grid gap-2 sm:grid-cols-3">{KINDS.map(([id, label, about, Icon]) => <label key={id} className={cn("flex min-h-14 cursor-pointer items-center gap-3 rounded-lg border p-3 transition-colors focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2", value.propertyType === id ? "border-primary bg-brand-50" : "hover:bg-slate-50")}>
            <input type="radio" name="kind" className="sr-only" checked={value.propertyType === id} onChange={() => set({ propertyType: id })} /><Icon className={cn("h-5 w-5 shrink-0", value.propertyType === id ? "text-primary" : "text-slate-500")} aria-hidden /><span className="text-sm"><span className="block font-semibold">{label}</span><span className="text-muted-foreground">{about}</span></span></label>)}</div></fieldset>
          <Field label="Name" error={tried && wrong.name}>{(props) => <Input {...props} maxLength={200} placeholder="For example, Palm Court" value={value.name} onChange={(event) => set({ name: event.target.value })} />}</Field>
          <Field label="Address" error={tried && wrong.address}>{(props) => <Input {...props} maxLength={500} value={value.address} onChange={(event) => set({ address: event.target.value })} />}</Field>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Area or city" error={tried && wrong.region}>{(props) => <><Input {...props} list="areas" maxLength={100} autoComplete="off" value={value.region} onChange={(event) => set({ region: event.target.value })} /><datalist id="areas">{AREAS.map((area) => <option key={area} value={area} />)}</datalist></>}</Field>
            <Field label="Status">{(props) => <select {...props} className={selectClass} value={value.status} onChange={(event) => set({ status: event.target.value })}><option value="active">Active</option><option value="inactive">Not active</option><option value="under_maintenance">Under maintenance</option></select>}</Field>
          </div>
          <div><p className="mb-1.5 text-sm font-medium">Photos <span className="font-normal text-muted-foreground">(optional)</span></p><PhotoPicker files={photos} onChange={setPhotos} max={10} disabled={save.isPending} /></div>
        </div></Section>
        {manager && <Section title="Its owner" note="If they already have a landlord account, the property links to it. If not, we make one and invite them."><div className="grid gap-5 sm:grid-cols-2">
          <Field label="Owner's email" error={tried && wrong.email}>{(props) => <Input {...props} type="email" inputMode="email" autoComplete="off" autoCapitalize="none" value={value.ownerEmail} onChange={(event) => set({ ownerEmail: event.target.value })} />}</Field>
          <Field label="Owner's name" hint="Needed if they are new to CrestManager.">{(props) => <Input {...props} maxLength={200} autoComplete="off" value={value.ownerName} onChange={(event) => set({ ownerName: event.target.value })} />}</Field>
        </div></Section>}
        <SaveError error={save.error} />
        <Button type="submit" className="w-full sm:w-auto" disabled={save.isPending}>{save.isPending ? (photos.length ? "Uploading and saving…" : "Adding…") : "Add property"}</Button>
      </form></Page>
    </div>
  );
}
