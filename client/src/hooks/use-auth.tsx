import { createContext, ReactNode, useContext } from "react";
import {
  useQuery,
  useMutation,
  UseMutationResult,
} from "@tanstack/react-query";
import type { User, InsertUser } from "@shared/schema";
import type { TeamAccess } from "@shared/team";
import { accessFor } from "@/lib/access";
import { getQueryFn, apiRequest, queryClient } from "../lib/queryClient";
import { turnOffPush } from "@/lib/pwa";
import { useToast } from "@/hooks/use-toast";

/** A company's staff use the manager's screens. What they can do comes with them. */
type SelectUser = User & { team?: TeamAccess };

type AuthContextType = {
  user: SelectUser | null;
  isLoading: boolean;
  error: Error | null;
  retry: () => void;
  /** Two-step sign-in answers with needsCode first, and signs nobody in until the code is sent too. */
  loginMutation: UseMutationResult<SelectUser | { needsCode: true }, Error, LoginData>;
  logoutMutation: UseMutationResult<void, Error, void>;
  registerMutation: UseMutationResult<SelectUser, Error, InsertUser>;
};

type LoginData = { email: string; password: string; remember?: boolean; code?: string };

export const AuthContext = createContext<AuthContextType | null>(null);
export function AuthProvider({ children }: { children: ReactNode }) {
  const { toast } = useToast();
  const {
    data: user,
    error,
    isLoading,
    refetch,
  } = useQuery<SelectUser | undefined, Error>({
    queryKey: ["/api/user"],
    queryFn: getQueryFn({ on401: "returnNull" }),
  });

  const loginMutation = useMutation({
    mutationFn: async (credentials: LoginData) => {
      const res = await apiRequest("POST", "/api/login", credentials);
      return (await res.json()) as SelectUser | { needsCode: true };
    },
    onSuccess: (user) => {
      if ("needsCode" in user) return;
      queryClient.setQueryData(["/api/user"], user);
      // Invalidate all queries to refresh data with authenticated session
      queryClient.invalidateQueries();
    },
    // The sign-in page shows what went wrong beside the form.
  });

  const registerMutation = useMutation({
    mutationFn: async (credentials: InsertUser) => {
      const res = await apiRequest("POST", "/api/register", credentials);
      return await res.json();
    },
    onSuccess: (user: SelectUser) => {
      queryClient.setQueryData(["/api/user"], user);
      // Invalidate all queries to refresh data with authenticated session
      queryClient.invalidateQueries();
    },
    // The sign-in page shows what went wrong beside the form.
  });

  const logoutMutation = useMutation({
    mutationFn: async () => {
      await turnOffPush().catch(() => undefined);
      await apiRequest("POST", "/api/logout");
    },
    onSuccess: () => {
      // Drop everything cached for this person before anyone else signs in.
      queryClient.clear();
      queryClient.setQueryData(["/api/user"], null);
    },
    onError: (error: Error) => {
      toast({
        title: "You're still signed in",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  return (
    <AuthContext.Provider
      value={{
        user: user ?? null,
        isLoading,
        error,
        retry: () => void refetch(),
        loginMutation,
        logoutMutation,
        registerMutation,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}

export function useAccess() {
  const { user } = useAuth();
  return accessFor(user?.team);
}
