import { useMutation, useQuery } from "@tanstack/react-query";
import { BedDouble, Bell, CalendarDays, Hotel, Info, MessageCircle, ShieldCheck, UserRoundSearch, WalletCards, Wrench, type LucideIcon } from "lucide-react";
import { Empty, Loaded, Page, Section } from "@/components/app/ui";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { ThisDevice } from "@/components/layout/app-status";
import { Header } from "@/components/layout/header";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { count, showTime } from "@/lib/format";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { cn } from "@/lib/utils";
import type { Notification } from "@shared/schema";

const ICONS: Record<string, LucideIcon> = { maintenance_request: Wrench, maintenance_update: Wrench, staff_assignment: Wrench, payment: WalletCards, rent: WalletCards, finance: WalletCards, lease: CalendarDays, application: UserRoundSearch, message: MessageCircle, shortlet: BedDouble, hotel: Hotel, kyc_review: ShieldCheck };

export default function Notifications() {
  const { user } = useAuth();
  const { toast } = useToast();
  const notifications = useQuery<Notification[]>({ queryKey: ["/api/notifications"] });
  const unread = (notifications.data ?? []).filter((item) => !item.isRead);
  const markRead = useMutation({
    mutationFn: (ids: string[]) => Promise.all(ids.map((id) => apiRequest("PATCH", `/api/notifications/${id}/read`))),
    onError: () => toast({ title: "Not marked as read", description: "Check your connection and try again.", variant: "destructive" }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["/api/notifications"] }),
  });
  return (
    <div className="app-container">
      <Header title="Notifications" showBack />
      <Page className="max-w-4xl">
        <ThisDevice />
        <Section title="Latest" note={notifications.data && (unread.length ? count(unread.length, "unread notification") : "Nothing unread")} flush
          action={unread.length > 0 && <Button size="sm" variant="outline" disabled={markRead.isPending} onClick={() => markRead.mutate(unread.map((item) => item.id))}>{markRead.isPending ? "Saving…" : "Mark all as read"}</Button>}>
          <Loaded queries={[notifications]} what="your notifications">{notifications.data?.length ? <ul className="divide-y">{notifications.data.map((item) => {
            const Icon = ICONS[item.type] ?? Info;
            return <li key={item.id} className={cn("flex items-start gap-3 px-4 py-3", !item.isRead && "bg-brand-50")}>
              <Icon className={cn("mt-0.5 h-5 w-5 shrink-0", item.isRead ? "text-slate-500" : "text-primary")} aria-hidden />
              <div className="min-w-0 flex-1"><p className={cn("break-words", item.isRead ? "font-medium" : "font-semibold")}>{!item.isRead && <span className="sr-only">Unread: </span>}{item.title}</p>
                <p className="break-words text-sm">{item.message}</p><p className="mt-0.5 text-sm text-muted-foreground">{showTime(item.createdAt)}</p></div>
              {!item.isRead && <Button size="sm" variant="ghost" className="-mr-2" disabled={markRead.isPending} aria-label={`Mark as read: ${item.title}`} onClick={() => markRead.mutate([item.id])}>Mark read</Button>}
            </li>;
          })}</ul> : <Empty icon={Bell} title="Nothing new">Rent, payments, repairs and approvals will show up here.</Empty>}</Loaded>
        </Section>
      </Page>
      <BottomNavigation role={user?.role ?? ""} active="" />
    </div>
  );
}
