import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import { ArrowLeft, Bell } from "lucide-react";
import CowrisLogo from "@/assets/cowris-logo.jpg";
import { pageWidth } from "@/components/app/ui";
import { isTopLevel, menuFor, usesShell } from "@/components/layout/navigation";
import { useAccess, useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";
import type { Notification } from "@shared/schema";

interface HeaderProps {
  title: string;
  subtitle?: string;
  showBack?: boolean;
  showNotifications?: boolean;
  /** Kept for the pages that pass it. Everyone now has the one brand colour. */
  bgColor?: string;
  action?: React.ReactNode;
}

export function Header({ title, subtitle, showBack = false, showNotifications = false, action }: HeaderProps) {
  const [path, setLocation] = useLocation();
  const { user } = useAuth();
  const access = useAccess();
  const shell = usesShell(user?.role);
  const bell = (shell || showNotifications) && path !== "/notifications";
  const back = showBack && !(shell && isTopLevel(path, menuFor(user!.role, access)));

  const { data: notifications = [] } = useQuery<Notification[]>({ queryKey: ["/api/notifications"], enabled: bell });
  const unread = notifications.filter((n) => !n.isRead).length;

  useEffect(() => { document.title = `${title} · CrestManager`; return () => { document.title = "CrestManager"; }; }, [title]);

  const goBack = () => {
    // Opened straight from a notification or the home screen: nothing to go back to.
    if (window.history.length > 1) window.history.back();
    else setLocation("/");
  };
  const icon = cn("relative grid h-11 w-11 shrink-0 place-items-center rounded-md transition-colors", "text-white hover:bg-white/15 focus-visible:outline-white", shell && "lg:text-slate-700 lg:hover:bg-slate-100 lg:focus-visible:outline-ring");

  return (
    <header className={cn("text-white print:hidden", shell ? "bg-brand-900 lg:bg-transparent lg:text-foreground" : "bg-primary")}><div className={cn(pageWidth, "flex min-h-16 items-center justify-between gap-2 py-2", shell && "lg:min-h-[84px] lg:pt-4")}>
      <div className="flex min-w-0 items-center gap-2">
        {back && <button type="button" onClick={goBack} aria-label="Back" className={cn(icon, "-ml-2")}><ArrowLeft className="h-5 w-5" /></button>}
        {!shell && <img src={CowrisLogo} alt="" className="mr-1 h-9 w-9 rounded-lg" />}
        <div className="min-w-0">
          <h1 className={cn("text-balance break-words text-[19px] leading-tight md:text-[22px]", shell && "lg:text-[28px]")}>{title}</h1>
          {subtitle && <p className={cn("text-sm", "text-brand-100", shell && "lg:text-muted-foreground")}>{subtitle}</p>}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {/* The bar is dark on phones, so the main button turns white there. */}
        {action && <div className={cn("flex items-center gap-2", "max-lg:text-foreground max-lg:[&_.bg-primary]:bg-white max-lg:[&_.bg-primary]:text-brand-900 max-lg:[&_.bg-primary:hover]:bg-brand-100 max-lg:[&_:focus-visible]:ring-white max-lg:[&_:focus-visible]:ring-offset-brand-900")}>{action}</div>}
        {bell && <Link href="/notifications" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} className={cn(icon, "-mr-2")}>
          <Bell className="h-5 w-5" />
          {unread > 0 && <span aria-hidden className="absolute right-0.5 top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-destructive px-1 text-xs font-semibold text-white">{unread > 99 ? "99+" : unread}</span>}
        </Link>}
      </div>
    </div></header>
  );
}
