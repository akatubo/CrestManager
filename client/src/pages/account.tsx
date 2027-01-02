import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { LogOut, MessageCircle } from "lucide-react";
import { Field, Page, SaveError, Section } from "@/components/app/ui";
import { TwoStep } from "@/components/app/two-step";
import { PasswordInput } from "@/components/app/password-input";
import { naira, useFinanceAction } from "@/components/finance/shared";
import { Header } from "@/components/layout/header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useAccess, useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { showFirstProblem } from "@/lib/forms";
import { apiRequest } from "@/lib/queryClient";
import { PERMISSIONS, PERMISSION_KEYS, TEAM_ROLES } from "@shared/team";

const BLANK = { currentPassword: "", newPassword: "", again: "" };
const ALERTS = [
  ["emailNotifications", "Email", "Send alerts to your email as well as your phone"],
  ["maintenanceAlerts", "Repairs", "New repair requests and how they are going"],
  ["paymentReminders", "Rent", "Payments to check and rent that is overdue"],
] as const;

function Details() {
  const { user } = useAuth();
  const [name, setName] = useState(user?.name ?? ""), [phone, setPhone] = useState(user?.phone ?? ""), [tried, setTried] = useState(false);
  const save = useFinanceAction({ success: "Details saved", quiet: true });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setTried(true);
    if (!name.trim()) return showFirstProblem(event);
    save.mutate({ method: "PATCH", url: "/api/user", body: { name: name.trim(), phone } });
  };
  return (
    <Section title="Your details" note={user?.email}>
      <form noValidate className="space-y-4" onSubmit={submit}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" error={tried && !name.trim() && "Enter your name."}>{(props) => <Input {...props} maxLength={200} autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} />}</Field>
          <Field label="Phone" optional>{(props) => <Input {...props} type="tel" autoComplete="tel" placeholder="+234 803 000 0000" value={phone} onChange={(event) => setPhone(event.target.value)} />}</Field>
        </div>
        <SaveError error={save.error} />
        <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save details"}</Button>
      </form>
    </Section>
  );
}

/** Each switch saves as it is changed. */
function Alerts() {
  const { user } = useAuth();
  const save = useFinanceAction({ success: "Saved", quiet: true });
  const changing = save.isPending ? (save.variables?.body as Record<string, boolean>) : {};
  return (
    <Section title="Alerts" note="Approvals, renewals and messages always reach you. Everything is also listed in Notifications." flush>
      <ul className="divide-y">{ALERTS.map(([key, label, note]) => <li key={key} className="flex min-h-14 items-center justify-between gap-4 px-4 py-3">
        <label htmlFor={key} className="flex-1 cursor-pointer"><span className="font-medium">{label}</span><span className="block text-sm text-muted-foreground">{note}</span></label>
        <Switch id={key} checked={changing[key] ?? user?.[key] ?? false} disabled={save.isPending} onCheckedChange={(on) => save.mutate({ method: "PATCH", url: "/api/user", body: { [key]: on } })} />
      </li>)}</ul>
      {save.error && <div className="p-4"><SaveError error={save.error} /></div>}
    </Section>
  );
}

/** Only people they can really write to. */
function Help() {
  const contacts = useQuery<{ id: string; name: string; about: string }[]>({ queryKey: ["/api/contacts"] });
  if (!contacts.data?.length) return null;
  return (
    <Section title="Help" note="Write to whoever looks after your properties.">
      <p className="mb-3 text-sm">{contacts.data.map((person) => person.name).join(", ")}</p>
      <Button asChild variant="outline"><Link href="/landlord/messages"><MessageCircle aria-hidden />Send a message</Link></Button>
    </Section>
  );
}

function Password() {
  const { toast } = useToast();
  const [password, setPassword] = useState(BLANK), [tried, setTried] = useState(false);
  const change = useMutation({
    mutationFn: () => apiRequest("PATCH", "/api/user/password", { currentPassword: password.currentPassword, newPassword: password.newPassword }),
    onSuccess: () => { setPassword(BLANK); setTried(false); toast({ title: "Password changed" }); },
  });
  const bind = (key: keyof typeof BLANK) => ({ value: password[key], onChange: (event: { target: { value: string } }) => setPassword({ ...password, [key]: event.target.value }) });
  const problems = {
    currentPassword: !password.currentPassword && "Enter the password you use now.",
    newPassword: password.newPassword.length < 8 && "Use at least 8 characters.",
    again: password.again !== password.newPassword && "This doesn't match the new password.",
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setTried(true);
    if (Object.values(problems).some(Boolean)) return showFirstProblem(event);
    change.mutate();
  };
  return (
    <Section title="Change password">
      <form noValidate className="space-y-4" onSubmit={submit}>
        <Field label="Current password" error={tried && problems.currentPassword}>{(props) => <PasswordInput {...props} what="current password" autoComplete="current-password" {...bind("currentPassword")} />}</Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="New password" hint="At least 8 characters." error={tried && problems.newPassword}>{(props) => <PasswordInput {...props} what="new password" autoComplete="new-password" {...bind("newPassword")} />}</Field>
          <Field label="New password again" error={(tried || password.again.length >= password.newPassword.length) && !!password.again && problems.again}>{(props) => <PasswordInput {...props} what="repeated password" autoComplete="new-password" {...bind("again")} />}</Field>
        </div>
        <SaveError error={change.error} />
        <Button type="submit" variant="outline" disabled={change.isPending}>{change.isPending ? "Changing…" : "Change password"}</Button>
      </form>
    </Section>
  );
}

/** Details, password and sign-out for managers, their staff and landlords. */
export default function Account() {
  const { user, logoutMutation } = useAuth();
  const { team } = useAccess();
  const landlord = user?.role === "landlord";
  return (
    <div className="app-container">
      <Header title={landlord ? "Settings" : "Your account"} showBack />
      <Page className="max-w-3xl">
        {team && <Section title={`${TEAM_ROLES[team.role]} at ${team.companyName}`} note={`${team.companyName} decides what you can do. Ask them if you need something changed.`}>
          <ul className="list-disc space-y-1 pl-5 text-sm">{PERMISSION_KEYS.filter((key) => team.permissions[key]).map((key) => <li key={key}>{PERMISSIONS[key]}{key === "confirm_money" && `: ${naira(team.confirmLimit)}`}</li>)}
            {!PERMISSION_KEYS.some((key) => team.permissions[key]) && <li>View the properties you've been given</li>}</ul>
        </Section>}
        <Details />
        {landlord && <Alerts />}
        <Password />
        <TwoStep />
        {landlord && <Help />}
        <Button variant="outline" disabled={logoutMutation.isPending} onClick={() => logoutMutation.mutate()}><LogOut aria-hidden />{logoutMutation.isPending ? "Signing out…" : "Sign out"}</Button>
      </Page>
    </div>
  );
}
