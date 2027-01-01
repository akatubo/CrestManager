import { useState, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocation, useSearch } from "wouter";
import { Header } from "@/components/layout/header";
import { Confirm, Empty, LoadError, Page, PageTabs, RowsLoading, Section, type Question } from "@/components/app/ui";
import { useAccess, useAuth } from "@/hooks/use-auth";
import { opens } from "@/lib/access";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";

export { nairaText as naira } from "@shared/hotel";
export { showDate } from "@/lib/format";
export { selectClass } from "@/components/app/ui";

/** The parts of Payments, for whoever can open them. */
export function PaymentTabs() {
  const { user } = useAuth();
  const access = useAccess();
  const [path] = useLocation(), expenses = new URLSearchParams(useSearch()).get("show") === "expenses";
  const money = access.can("record_money", "confirm_money");
  const checks = useQuery<unknown[]>({ queryKey: ["/api/checks"], enabled: user?.role === "property_manager" && opens(access, "/checks") });
  const tabs = [
    { href: "/rent-schedule", label: "Rent", show: opens(access, "/rent-schedule"), here: path === "/rent-schedule" },
    { href: "/financials", label: "Records", show: money || access.sees("rent"), here: path === "/financials" && !expenses },
    { href: "/financials?show=expenses", label: "Expenses", show: money || access.sees("income"), here: path === "/financials" && expenses },
    { href: "/checks", label: "To check", show: user?.role === "property_manager" && opens(access, "/checks"), here: path === "/checks", number: checks.data?.length },
  ].filter((tab) => tab.show);
  return <PageTabs label="Payments" tabs={tabs} />;
}

export function FinancePage({ title, subtitle, current, action, children }: { title: string; subtitle?: string; current?: string; action?: ReactNode; children: ReactNode }) {
  const payments = ["/rent-schedule", "/financials", "/checks"].includes(current ?? "");
  return (
    <div className="app-container">
      <Header title={title} subtitle={subtitle} showBack action={action} />
      <Page className="max-w-5xl print:p-0">{payments && <PaymentTabs />}<div>{children}</div></Page>
    </div>
  );
}

/** Loading, error and empty states, so a failed request never looks like "nothing owed". */
export function QueryState({ query, empty, children }: { query: { isLoading: boolean; isError: boolean; error: unknown; refetch: () => unknown; isFetching?: boolean }; empty?: string | false; children: ReactNode }) {
  if (query.isLoading) return <Section flush><RowsLoading /></Section>;
  if (query.isError) return <Section flush><LoadError queries={[query]} what="this page" /></Section>;
  if (empty) return <Section flush><Empty title={empty} /></Section>;
  return <>{children}</>;
}

/** Send (POST unless told otherwise), then refresh everything money-related, since one action moves several totals. */
export function useFinanceAction(options: { success: string | ((result: any) => string); onSuccess?: (result: any) => void; /** The error is shown next to the form instead. */ quiet?: boolean }) {
  const { toast } = useToast();
  return useMutation({
    mutationFn: async ({ url, body, method = "POST" }: { url: string; body: unknown; method?: string }) => (await apiRequest(method, url, body)).json(),
    onSuccess: (result) => {
      queryClient.invalidateQueries();
      // Staff entries above their limit, or any an officer makes, wait for a check.
      toast({ title: result?.status === "checking" ? "Saved. It counts once it has been checked" : typeof options.success === "string" ? options.success : options.success(result) });
      options.onSuccess?.(result);
    },
    onError: (error: Error) => void (options.quiet || toast({ title: "That didn't work", description: error.message, variant: "destructive" })),
  });
}

type Request = { url: string; method?: string; /** What to send. Given the reason, if one was asked for. */ body?: unknown | ((reason?: string) => unknown); /** What to say once it's done. */ said?: string };

/** Ask first, naming who, what and how much, then save. Put `dialog` anywhere on the page. */
export function useAsk(onSuccess?: (result: any) => void) {
  const [asking, setAsking] = useState<{ question: Question; request: Request } | null>(null);
  const save = useFinanceAction({ success: () => asking?.request.said ?? "Saved", quiet: true, onSuccess: (result) => { setAsking(null); onSuccess?.(result); } });
  return {
    ask: (question: Question, request: Request) => { save.reset(); setAsking({ question, request }); },
    dialog: <Confirm question={asking?.question ?? null} pending={save.isPending} error={save.error} onClose={() => setAsking(null)}
      run={(reason) => { if (asking) { const { url, method, body } = asking.request; save.mutate({ url, method, body: typeof body === "function" ? body(reason) : body ?? {} }); } }} />,
  };
}
