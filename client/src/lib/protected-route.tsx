import { useAccess, useAuth } from "@/hooks/use-auth";
import { opens } from "@/lib/access";
import { Button } from "@/components/ui/button";
import { Loader2 } from "lucide-react";
import { Redirect, Route } from "wouter";
import type { User } from "@shared/schema";

export function ProtectedRoute({
  path,
  component: Component,
  allowedRoles,
}: {
  path: string;
  component: () => React.JSX.Element;
  allowedRoles?: User["role"][];
}) {
  const { user, isLoading, error, retry } = useAuth();
  const access = useAccess();

  const needsKyc =
    !!user &&
    (user.role === "tenant" || user.role === "maintenance_staff") &&
    user.kycStatus !== "approved" &&
    path !== "/kyc-verification";

  return (
    <Route path={path}>
      {isLoading ? (
        <div className="flex items-center justify-center min-h-screen">
          <Loader2 className="h-8 w-8 animate-spin text-border" />
        </div>
      ) : !user && error ? (
        <main className="grid min-h-screen place-items-center p-6 text-center">
          <div className="max-w-sm">
            <h1 className="text-xl font-semibold">Can't reach CrestManager</h1>
            <p className="mt-2 text-sm text-muted-foreground">Check your internet connection. You haven't been signed out.</p>
            <Button className="mt-6" onClick={retry}>Try again</Button>
          </div>
        </main>
      ) : !user ? (
        <Redirect to="/auth" />
      ) : needsKyc ? (
        <Redirect to="/kyc-verification" />
      ) : (allowedRoles && !allowedRoles.includes(user.role)) || !opens(access, path) ? (
        <Redirect to="/" />
      ) : (
        <Component />
      )}
    </Route>
  );
}
