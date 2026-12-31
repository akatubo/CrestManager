import { useState } from "react";
import { Link, useLocation } from "wouter";
import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import CowrisLogo from "@/assets/cowris-logo.jpg";

function AuthShell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-gray-50 flex">
      <div className="w-full max-w-md mx-auto bg-white min-h-screen flex flex-col">
        <div className="bg-primary text-white p-8 text-center">
          <img src={CowrisLogo} alt="CowrisProManager" className="h-16 w-auto rounded-lg mx-auto" />
        </div>
        <div className="flex-1 p-6">
          <Card>
            <CardHeader><CardTitle>{title}</CardTitle></CardHeader>
            <CardContent>{children}</CardContent>
          </Card>
          <p className="mt-6 text-center text-sm">
            <Link href="/auth" className="text-primary underline underline-offset-4">Back to sign in</Link>
          </p>
        </div>
      </div>
    </div>
  );
}

export function ForgotPassword() {
  const [email, setEmail] = useState("");
  const request = useMutation({
    mutationFn: async () => {
      await apiRequest("POST", "/api/forgot-password", { email });
    },
  });

  return (
    <AuthShell title="Reset your password">
      {request.isSuccess ? (
        <p role="status" className="text-sm text-gray-700">
          If {email} has an account, a reset link is on its way. It works for 1 hour. Check your spam folder if you don't see it.
        </p>
      ) : (
        <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); request.mutate(); }}>
          <p className="text-sm text-gray-600">Enter your email and we'll send you a link to choose a new password.</p>
          <div>
            <Label htmlFor="forgot-email">Email</Label>
            <Input id="forgot-email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
          </div>
          {request.isError && <p role="alert" className="text-sm text-destructive">{request.error.message}</p>}
          <Button type="submit" className="w-full" disabled={request.isPending}>
            {request.isPending ? "Sending…" : "Send reset link"}
          </Button>
        </form>
      )}
    </AuthShell>
  );
}

export function ResetPassword() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  // Kept after the # so it is never sent to a server when the page loads.
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get("token") ?? "");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const mismatch = confirmation.length > 0 && password !== confirmation;

  const reset = useMutation({
    mutationFn: async () => {
      await apiRequest("POST", "/api/reset-password", { token, password });
    },
    onSuccess: () => {
      // Every session for this account has ended, including one in this browser.
      queryClient.clear();
      toast({ title: "Password updated", description: "Sign in with your new password." });
      setLocation("/auth", { replace: true });
    },
  });

  if (!token) {
    return (
      <AuthShell title="This link doesn't work">
        <p className="text-sm text-gray-700">
          The reset link is incomplete.{" "}
          <Link href="/forgot-password" className="text-primary underline underline-offset-4">Request a new one</Link>.
        </p>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Choose a new password">
      <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); if (password === confirmation) reset.mutate(); }}>
        <div>
          <Label htmlFor="new-password">New password</Label>
          <Input id="new-password" type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} />
          <p className="mt-1 text-xs text-gray-500">At least 8 characters.</p>
        </div>
        <div>
          <Label htmlFor="confirm-password">Confirm new password</Label>
          <Input id="confirm-password" type="password" autoComplete="new-password" required aria-invalid={mismatch} value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
          {mismatch && <p role="alert" className="mt-1 text-sm text-destructive">Passwords don't match.</p>}
        </div>
        {reset.isError && (
          <p role="alert" className="text-sm text-destructive">
            {reset.error.message}{" "}
            <Link href="/forgot-password" className="underline underline-offset-4">Request a new link</Link>
          </p>
        )}
        <Button type="submit" className="w-full" disabled={reset.isPending || !password || password !== confirmation}>
          {reset.isPending ? "Saving…" : "Save new password"}
        </Button>
      </form>
    </AuthShell>
  );
}
