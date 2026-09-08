import { useAuth } from "@/hooks/use-auth";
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
  const { user, isLoading } = useAuth();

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
      ) : !user ? (
        <Redirect to="/auth" />
      ) : needsKyc ? (
        <Redirect to="/kyc-verification" />
      ) : allowedRoles && !allowedRoles.includes(user.role) ? (
        <Redirect to="/" />
      ) : (
        <Component />
      )}
    </Route>
  );
}
