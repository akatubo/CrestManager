import type { ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { Link } from "wouter";
import { BedDouble, CalendarClock, ClipboardCheck, FileText, FilePen, Handshake, Hotel, Scale, WalletCards } from "lucide-react";
import { Header } from "@/components/layout/header";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useAccess, useAuth } from "@/hooks/use-auth";
import { opens } from "@/lib/access";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";

export { nairaText as naira } from "@shared/hotel";

/** For YYYY-MM-DD dates, which must not shift with the viewer's time zone. */
export const showDate = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export const selectClass = "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm";

const LINKS: { href: string; label: string; icon: typeof Scale; company?: boolean }[] = [
  { href: "/financials", label: "Payments & expenses", icon: WalletCards },
  { href: "/checks", label: "Money to check", icon: ClipboardCheck, company: true },
  { href: "/rent-schedule", label: "Rent due", icon: CalendarClock },
  { href: "/renewals", label: "Renewals", icon: FilePen },
  { href: "/shortlets", label: "Shortlets", icon: BedDouble },
  { href: "/hotels", label: "Hotels", icon: Hotel },
  { href: "/balances", label: "Who owes whom", icon: Scale },
  { href: "/statement", label: "Statement", icon: FileText },
  { href: "/agreements", label: "Management terms", icon: Handshake },
];

export function FinanceLinks({ current }: { current?: string }) {
  const { user } = useAuth();
  const access = useAccess();
  const links = LINKS.filter(({ href, company }) => opens(access, href) && (!company || user?.role === "property_manager"));
  if (!links.length) return null;
  return (
    <nav aria-label="Finance" className="mb-6 flex flex-wrap gap-2 print:hidden">
      {links.map(({ href, label, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          aria-current={href === current ? "page" : undefined}
          className={`inline-flex items-center gap-2 rounded-full border px-3 py-2 text-sm font-medium ${href === current ? "border-slate-900 bg-slate-900 text-white" : "bg-white text-slate-700 hover:bg-slate-50"}`}
        >
          <Icon className="h-4 w-4" />{label}
        </Link>
      ))}
    </nav>
  );
}

export function FinancePage({ title, subtitle, current, children }: { title: string; subtitle: string; current?: string; children: ReactNode }) {
  const { user } = useAuth();
  const landlord = user?.role === "landlord";
  return (
    <div className="app-container">
      <div className="print:hidden"><Header title={title} subtitle={subtitle} showBack bgColor={landlord ? "bg-landlord" : "bg-manager"} /></div>
      <main className="mx-auto max-w-5xl px-4 py-6 pb-24 md:px-8 print:p-0">
        <FinanceLinks current={current} />
        {children}
      </main>
      <div className="print:hidden"><BottomNavigation role={user?.role || "property_manager"} active="reports" /></div>
    </div>
  );
}

/** Loading, error and empty states, so a failed request never looks like "nothing owed". */
export function QueryState({ query, empty, children }: { query: { isLoading: boolean; isError: boolean; error: unknown; refetch: () => unknown }; empty?: string | false; children: ReactNode }) {
  if (query.isLoading) return <div className="h-24 animate-pulse rounded-xl bg-slate-100" role="status" aria-label="Loading" />;
  if (query.isError) {
    return (
      <Card><CardContent className="flex items-center justify-between gap-3 p-5 text-sm">
        <span role="alert">{query.error instanceof Error ? query.error.message : "This could not load."}</span>
        <Button variant="outline" size="sm" onClick={() => query.refetch()}>Try again</Button>
      </CardContent></Card>
    );
  }
  if (empty) return <Card><CardContent className="p-8 text-center text-sm text-slate-600">{empty}</CardContent></Card>;
  return <>{children}</>;
}

/** Send (POST unless told otherwise), then refresh everything money-related, since one action moves several totals. */
export function useFinanceAction(options: { success: string | ((result: any) => string); onSuccess?: (result: any) => void }) {
  const { toast } = useToast();
  return useMutation({
    mutationFn: async ({ url, body, method = "POST" }: { url: string; body: unknown; method?: string }) => (await apiRequest(method, url, body)).json(),
    onSuccess: (result) => {
      queryClient.invalidateQueries();
      // Staff entries above their limit, or any an officer makes, wait for a check.
      toast({ title: result?.status === "checking" ? "Saved. It counts once it has been checked" : typeof options.success === "string" ? options.success : options.success(result) });
      options.onSuccess?.(result);
    },
    onError: (error: Error) => toast({ title: "That didn't work", description: error.message, variant: "destructive" }),
  });
}
