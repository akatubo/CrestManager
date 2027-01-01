import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Link, useLocation, useSearch } from "wouter";
import { NewAccount } from "@/components/app/new-account";
import { Field, Page, SaveError, Section, selectClass } from "@/components/app/ui";
import { useUnitLease } from "@/components/app/unit-lease";
import { Header } from "@/components/layout/header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { isEmail, showFirstProblem } from "@/lib/forms";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useTenants } from "@/lib/records";

type Added = { user: { id: string; name: string; email: string }; temporaryPassword: string; inviteEmailSent: boolean };
const EMPTY = { name: "", email: "", phone: "" };

export default function AddTenant() {
  const search = useSearch(), params = new URLSearchParams(search), [, go] = useLocation();
  const [existing, setExisting] = useState(""), [value, setValue] = useState(EMPTY), [tried, setTried] = useState(false), [added, setAdded] = useState<Added | null>(null);
  const lease = useUnitLease({ propertyId: params.get("property") ?? "", unitId: params.get("unit") ?? "" }), { unit } = lease;
  const without = (useTenants().data ?? []).filter((row) => !row.unitId).sort((a, b) => a.name.localeCompare(b.name));
  const set = (part: Partial<typeof value>) => setValue({ ...value, ...part });
  const wrong = { name: !value.name.trim() && "Enter their full name.", email: !isEmail(value.email) && "Enter a full email address, such as name@example.com." };
  const save = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/tenants", {
      name: value.name.trim(), email: value.email.trim(), phone: value.phone.trim() || undefined,
      ...(unit ? { unitId: unit.id, leaseStart: lease.start, leaseEnd: lease.end || undefined, ...lease.rentBody } : {}),
    })).json() as Promise<Added>,
    onSuccess: (result) => { queryClient.invalidateQueries(); setAdded(result); window.scrollTo(0, 0); },
  });
  const ready = !wrong.name && !wrong.email && lease.ready;
  const again = () => { setAdded(null); setValue(EMPTY); lease.reset(); setTried(false); };

  if (added) return (
    <div className="app-container"><Header title="Tenant added" showBack /><Page className="max-w-2xl">
      <NewAccount title={`${added.user.name} has been added`} name={added.user.name} email={added.user.email} emailed={added.inviteEmailSent} password={added.temporaryPassword}
        actions={<><Button asChild><Link href={`/tenants/${added.user.id}`}>View tenant</Link></Button><Button variant="outline" onClick={again}>Add another</Button></>}>
        <p className="text-sm text-muted-foreground">If they don't have a unit yet, you can give them one from their page.</p>
      </NewAccount></Page></div>
  );
  return (
    <div className="app-container">
      <Header title="Add a tenant" showBack />
      <Page className="max-w-2xl">
        {without.length > 0 && <Section title="Already on CrestManager?"><form className="space-y-3" onSubmit={(event) => { event.preventDefault(); if (existing) go(`/tenants/${existing}/unit${search ? `?${search}` : ""}`); }}><Field label="Tenants without a unit" hint="Choose someone to give them a unit and a lease, without making a new account.">{(props) => <select {...props} className={selectClass} value={existing} onChange={(event) => setExisting(event.target.value)}><option value="">Choose…</option>{without.map((row) => <option key={row.id} value={row.id}>{row.name} ({row.email})</option>)}</select>}</Field><Button type="submit" variant="outline" disabled={!existing}>Give them a unit</Button></form></Section>}
        <form noValidate className="space-y-6" onSubmit={(event) => { event.preventDefault(); setTried(true); if (ready) save.mutate(); else showFirstProblem(event); }}>
        <Section title="Who they are"><div className="space-y-5">
          <Field label="Full name" error={tried && wrong.name}>{(props) => <Input {...props} maxLength={200} autoComplete="off" value={value.name} onChange={(event) => set({ name: event.target.value })} />}</Field>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Email" hint="They sign in with this." error={tried && wrong.email}>{(props) => <Input {...props} type="email" inputMode="email" autoComplete="off" autoCapitalize="none" value={value.email} onChange={(event) => set({ email: event.target.value })} />}</Field>
            <Field label="Phone" optional>{(props) => <Input {...props} type="tel" autoComplete="off" placeholder="+234 803 000 0000" value={value.phone} onChange={(event) => set({ phone: event.target.value })} />}</Field>
          </div></div></Section>
        {lease.fields(tried)}
        <p className="text-sm text-muted-foreground">We create an account for them and email a one-time password.</p>
        <SaveError error={save.error} />
        <Button type="submit" className="w-full sm:w-auto" disabled={save.isPending}>{save.isPending ? "Adding…" : "Add tenant"}</Button>
      </form></Page>
    </div>
  );
}
