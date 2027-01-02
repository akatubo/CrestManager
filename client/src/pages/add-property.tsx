import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Link } from "wouter";
import { Hotel, House, KeyRound } from "lucide-react";
import { NewAccount } from "@/components/app/new-account";
import { draftOf, problemsWith, PropertyFields } from "@/components/app/property-form";
import { Field, Page, SaveError, Section } from "@/components/app/ui";
import { Header } from "@/components/layout/header";
import { Button } from "@/components/ui/button";
import { PhotoPicker } from "@/components/ui/file-upload";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/use-auth";
import { isEmail, showFirstProblem } from "@/lib/forms";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { uploadPhoto } from "@/lib/upload-photo";
import { cn } from "@/lib/utils";
import { isPhone } from "@shared/places";
import type { Property } from "@shared/schema";

const KINDS = [["tenancy_house", "Long-term lets", "Tenants on a lease", House], ["shortlet_apartment", "Shortlets", "Guests by the night", KeyRound], ["hotel", "Hotel", "Rooms run by a hotel", Hotel]] as const;

export default function AddProperty() {
  const manager = useAuth().user?.role === "property_manager";
  const [draft, setDraft] = useState(draftOf()), [kind, setKind] = useState<Property["propertyType"]>("tenancy_house"), [owner, setOwner] = useState({ email: "", name: "", phone: "" }), [photos, setPhotos] = useState<File[]>([]);
  const [tried, setTried] = useState(false), [added, setAdded] = useState<(Property & { ownerTemporaryPassword?: string; ownerInviteEmailSent: boolean }) | null>(null);
  const problems = problemsWith(draft), wrong = { email: manager && !isEmail(owner.email) && "Enter the owner's full email address.", phone: manager && !!owner.phone.trim() && !isPhone(owner.phone) && "Enter a full phone number, such as 0803 000 0000." };
  const save = useMutation({
    mutationFn: async () => {
      const photoUrls = await Promise.all(photos.map(uploadPhoto));
      return (await apiRequest("POST", "/api/properties", { ...draft, propertyType: kind, ...(manager ? { ownerEmail: owner.email.trim(), ownerName: owner.name.trim() || undefined, ownerPhone: owner.phone.trim() || undefined } : {}), photoUrls })).json();
    },
    onSuccess: (result) => { queryClient.invalidateQueries(); setAdded(result); window.scrollTo(0, 0); },
  });
  if (added) return (
    <div className="app-container"><Header title="Property added" showBack /><Page className="max-w-2xl">
      <NewAccount title={`${added.name} has been added`} name={owner.name.trim() || "the owner"} email={owner.email.trim()} emailed={added.ownerInviteEmailSent} password={added.ownerTemporaryPassword}
        actions={<><Button asChild><Link href={`/add-unit?property=${added.id}`}>Add its units</Link></Button><Button asChild variant="outline"><Link href={`/properties/${added.id}`}>View property</Link></Button></>}>
        {added.ownerTemporaryPassword && <p className="text-sm text-muted-foreground">We made a landlord account for {owner.name.trim()}, and they can see this property.</p>}
      </NewAccount></Page></div>
  );
  return (
    <div className="app-container">
      <Header title="Add a property" showBack />
      <Page className="max-w-2xl"><form noValidate className="space-y-6" onSubmit={(event) => { event.preventDefault(); setTried(true); if (![...Object.values(problems), ...Object.values(wrong)].some(Boolean)) save.mutate(); else showFirstProblem(event); }}>
        <PropertyFields boxed draft={draft} onChange={setDraft} problems={tried ? problems : {}}
          top={<fieldset><legend className="mb-1.5 text-sm font-medium">How is it let?</legend><div className="grid gap-2 sm:grid-cols-3">{KINDS.map(([id, label, about, Icon]) => <label key={id} className={cn("flex min-h-14 cursor-pointer items-center gap-3 rounded-lg border p-3 transition-colors focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2", kind === id ? "border-primary bg-brand-50" : "hover:bg-slate-50")}>
            <input type="radio" name="kind" className="sr-only" checked={kind === id} onChange={() => setKind(id)} /><Icon className={cn("h-5 w-5 shrink-0", kind === id ? "text-primary" : "text-slate-500")} aria-hidden /><span className="text-sm"><span className="block font-semibold">{label}</span><span className="text-muted-foreground">{about}</span></span></label>)}</div></fieldset>}
          photos={<div><p className="mb-1.5 text-sm font-medium">Photos</p><PhotoPicker files={photos} onChange={setPhotos} max={10} disabled={save.isPending} /></div>} />
        {manager && <Section title="Owner" note="If they already have a landlord account, the property links to it. If not, we make one and invite them."><div className="grid gap-5 sm:grid-cols-2">
          <Field label="Owner's email" error={tried && wrong.email}>{(props) => <Input {...props} type="email" inputMode="email" autoComplete="off" autoCapitalize="none" value={owner.email} onChange={(event) => setOwner({ ...owner, email: event.target.value })} />}</Field>
          <Field label="Owner's name" hint="Needed if they are new to CrestManager.">{(props) => <Input {...props} maxLength={200} autoComplete="off" value={owner.name} onChange={(event) => setOwner({ ...owner, name: event.target.value })} />}</Field>
          <Field label="Owner's phone" optional error={tried && wrong.phone} hint="Tenants never see this.">{(props) => <Input {...props} type="tel" inputMode="tel" maxLength={20} autoComplete="off" value={owner.phone} onChange={(event) => setOwner({ ...owner, phone: event.target.value })} />}</Field>
        </div></Section>}
        <SaveError error={save.error} />
        <Button type="submit" className="w-full sm:w-auto" disabled={save.isPending}>{save.isPending ? (photos.length ? "Uploading and saving…" : "Adding…") : "Add property"}</Button>
      </form></Page>
    </div>
  );
}
