import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { LogOut } from "lucide-react";
import { naira, useFinanceAction } from "@/components/finance/shared";
import { Header } from "@/components/layout/header";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { Field } from "@/components/shortlets/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useAccess, useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { PERMISSIONS, PERMISSION_KEYS, TEAM_ROLES } from "@shared/team";

/** Details, password and sign-out for a property manager and their staff. */
export default function Account() {
  const { user, logoutMutation } = useAuth();
  const { team } = useAccess();
  const { toast } = useToast();
  const [name, setName] = useState(user?.name ?? ""), [phone, setPhone] = useState(user?.phone ?? "");
  const [password, setPassword] = useState({ currentPassword: "", newPassword: "", again: "" });
  const details = useFinanceAction({ success: "Details saved" });
  const change = useMutation({
    mutationFn: () => apiRequest("PATCH", "/api/user/password", { currentPassword: password.currentPassword, newPassword: password.newPassword }),
    onSuccess: () => { setPassword({ currentPassword: "", newPassword: "", again: "" }); toast({ title: "Password changed" }); },
    onError: (error: Error) => toast({ title: "That didn't work", description: error.message, variant: "destructive" }),
  });
  const bind = (key: keyof typeof password) => ({ id: key, type: "password", required: true, value: password[key], onChange: (event: { target: { value: string } }) => setPassword({ ...password, [key]: event.target.value }) });
  const differ = !!password.again && password.again !== password.newPassword;
  return (
    <div className="app-container">
      <Header title="Your account" subtitle={user?.email} showBack bgColor="bg-manager" />
      <main className="mx-auto max-w-2xl space-y-5 px-4 py-6 pb-24 md:px-8">
        {team && <Card><CardContent className="space-y-2 p-5 text-sm">
          <h2 className="text-base font-semibold">{TEAM_ROLES[team.role]} at {team.companyName}</h2>
          <p className="text-slate-600">What you can do:</p>
          <ul className="list-disc space-y-1 pl-5">{PERMISSION_KEYS.filter((key) => team.permissions[key]).map((key) => <li key={key}>{PERMISSIONS[key]}{key === "confirm_money" && `: ${naira(team.confirmLimit)}`}</li>)}
            {!PERMISSION_KEYS.some((key) => team.permissions[key]) && <li>View the properties you've been given</li>}</ul>
          <p className="text-slate-600">{team.companyName} decides this. Ask them if you need something changed.</p>
        </CardContent></Card>}
        <Card><CardContent className="p-5"><form className="space-y-4" onSubmit={(event) => { event.preventDefault(); details.mutate({ method: "PATCH", url: "/api/user", body: { name, phone } }); }}>
          <h2 className="font-semibold">Your details</h2>
          <div className="grid gap-4 sm:grid-cols-2"><Field id="account-name" label="Name" required maxLength={200} autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} />
            <Field id="account-phone" label="Phone" type="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} /></div>
          <Button type="submit" disabled={details.isPending}>{details.isPending ? "Saving…" : "Save details"}</Button>
        </form></CardContent></Card>
        <Card><CardContent className="p-5"><form className="space-y-4" onSubmit={(event) => { event.preventDefault(); if (!differ) change.mutate(); }}>
          <h2 className="font-semibold">Change password</h2>
          <Field label="Current password" autoComplete="current-password" {...bind("currentPassword")} />
          <div className="grid gap-4 sm:grid-cols-2"><Field label="New password" autoComplete="new-password" minLength={8} hint="At least 8 characters." {...bind("newPassword")} />
            <Field label="New password again" autoComplete="new-password" hint={differ ? "These don't match." : undefined} {...bind("again")} /></div>
          <Button type="submit" disabled={change.isPending || differ}>{change.isPending ? "Changing…" : "Change password"}</Button>
        </form></CardContent></Card>
        <Button variant="outline" disabled={logoutMutation.isPending} onClick={() => logoutMutation.mutate()}><LogOut className="mr-2 h-4 w-4" />Sign out</Button>
      </main>
      <BottomNavigation role="property_manager" active="" />
    </div>
  );
}
