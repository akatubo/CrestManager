import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Link, useLocation, useSearch } from "wouter";
import { MailCheck } from "lucide-react";
import { LinkToSend } from "@/components/app/link-to-send";
import { Field, Page, SaveError, Section, selectClass } from "@/components/app/ui";
import { useUnitLease } from "@/components/app/unit-lease";
import { Header } from "@/components/layout/header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/use-auth";
import { isEmail, showFirstProblem } from "@/lib/forms";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useTenants } from "@/lib/records";
import { LINK_DAYS } from "@shared/application";

type Invited = { id: string; name: string; email: string; emailed: boolean; link?: string | null };
const EMPTY = { name: "", email: "", phone: "" };

/** Asks someone to apply for a unit. They get an account and a lease only once they're approved. */
export default function AddTenant() {
  const search = useSearch(), params = new URLSearchParams(search), [, go] = useLocation(), { user } = useAuth();
  const [existing, setExisting] = useState(""), [value, setValue] = useState(EMPTY), [tried, setTried] = useState(false), [invited, setInvited] = useState<Invited | null>(null);
  const lease = useUnitLease({ propertyId: params.get("property") ?? "", unitId: params.get("unit") ?? "", required: true }), { unit } = lease;
  const without = (useTenants().data ?? []).filter((row) => !row.unitId && user?.role === "property_manager").sort((a, b) => a.name.localeCompare(b.name));
  const set = (part: Partial<typeof value>) => setValue({ ...value, ...part });
  const wrong = { name: !value.name.trim() && "Enter their full name.", email: !isEmail(value.email) && "Enter a full email address, such as name@example.com." };
  const save = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/applications", {
      name: value.name.trim(), email: value.email.trim(), phone: value.phone.trim() || undefined, unitId: unit!.id, leaseStart: lease.start, leaseEnd: lease.end || undefined, ...lease.rentBody,
    })).json() as Promise<Invited>,
    onSuccess: (result) => { queryClient.invalidateQueries(); setInvited(result); window.scrollTo(0, 0); },
  });
  const ready = !wrong.name && !wrong.email && lease.ready && !!unit;
  const again = () => { setInvited(null); setValue(EMPTY); lease.reset(); setTried(false); };

  if (invited) return (
    <div className="app-container"><Header title="Applicant invited" showBack /><Page className="max-w-2xl">
      <section role="status" className="space-y-4 rounded-xl border bg-card p-5">
        <div className="flex items-start gap-3"><MailCheck className="mt-0.5 h-6 w-6 shrink-0 text-green-700" aria-hidden /><h2 className="min-w-0 break-words text-lg font-semibold">{invited.name} has been invited</h2></div>
        {invited.emailed ? <p className="break-words text-sm">We emailed a private link to <strong>{invited.email}</strong>. It works for {LINK_DAYS} days.</p> : <LinkToSend name={invited.name} link={invited.link ?? null} />}
        <p className="text-sm text-muted-foreground">The unit is held for them. You'll be told when their application is ready to check.</p>
        <div className="flex flex-wrap gap-2"><Button asChild><Link href={`/applicants/${invited.id}`}>View application</Link></Button><Button variant="outline" onClick={again}>Invite someone else</Button></div>
      </section></Page></div>
  );
  return (
    <div className="app-container">
      <Header title="Add a tenant" showBack />
      <Page className="max-w-2xl">
        {without.length > 0 && <Section title="Already on CrestManager?"><form className="space-y-3" onSubmit={(event) => { event.preventDefault(); if (existing) go(`/tenants/${existing}/unit${search ? `?${search}` : ""}`); }}><Field label="Tenants without a unit" hint="Choose someone to give them a unit and a lease, without making a new account.">{(props) => <select {...props} className={selectClass} value={existing} onChange={(event) => setExisting(event.target.value)}><option value="">Choose…</option>{without.map((row) => <option key={row.id} value={row.id}>{row.name} ({row.email})</option>)}</select>}</Field><Button type="submit" variant="outline" disabled={!existing}>Give them a unit</Button></form></Section>}
        <form noValidate className="space-y-6" onSubmit={(event) => { event.preventDefault(); setTried(true); if (ready) save.mutate(); else showFirstProblem(event); }}>
        <Section title="Who you're inviting"><div className="space-y-5">
          <Field label="Full name" error={tried && wrong.name}>{(props) => <Input {...props} maxLength={200} autoComplete="off" value={value.name} onChange={(event) => set({ name: event.target.value })} />}</Field>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Email" hint="Their private link goes here." error={tried && wrong.email}>{(props) => <Input {...props} type="email" inputMode="email" autoComplete="off" autoCapitalize="none" value={value.email} onChange={(event) => set({ email: event.target.value })} />}</Field>
            <Field label="Phone" optional>{(props) => <Input {...props} type="tel" autoComplete="off" placeholder="+234 803 000 0000" value={value.phone} onChange={(event) => set({ phone: event.target.value })} />}</Field>
          </div></div></Section>
        {lease.fields(tried)}
        <p className="text-sm text-muted-foreground">They'll be asked for their ID, work and guarantor details. The unit is held while you check them. Their account, lease and rent start only when you approve them.</p>
        <SaveError error={save.error} />
        <Button type="submit" className="w-full sm:w-auto" disabled={save.isPending}>{save.isPending ? "Sending…" : "Send invitation"}</Button>
      </form></Page>
    </div>
  );
}
