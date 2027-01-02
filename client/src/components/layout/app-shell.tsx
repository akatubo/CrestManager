import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import { Ellipsis, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import CowrisLogo from "@/assets/cowris-logo.jpg";
import { Panel } from "@/components/app/ui";
import { AppStatus } from "@/components/layout/app-status";
import { isAt, menuFor, usesShell, type Group, type Place } from "@/components/layout/navigation";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAccess, useAuth } from "@/hooks/use-auth";
import { opens } from "@/lib/access";
import { cn } from "@/lib/utils";
import type { MaintenanceRequest, Notification } from "@shared/schema";

type Counts = Record<NonNullable<Place["badge"]>, number>;
const BADGE_WORDS: Record<keyof Counts, string> = { repairs: "open repairs", checks: "waiting to be checked", unread: "unread" };

function useCounts(): Counts {
  const { user } = useAuth();
  const access = useAccess(), manager = user?.role === "property_manager";
  const repairs = useQuery<MaintenanceRequest[]>({ queryKey: ["/api/maintenance"], enabled: opens(access, "/maintenance") });
  const checks = useQuery<unknown[]>({ queryKey: ["/api/checks"], enabled: manager && opens(access, "/checks") });
  const alerts = useQuery<Notification[]>({ queryKey: ["/api/notifications"] });
  return {
    repairs: repairs.data?.filter((row) => row.status !== "completed" && row.status !== "closed").length ?? 0,
    checks: checks.data?.length ?? 0,
    unread: alerts.data?.filter((row) => !row.isRead).length ?? 0,
  };
}

const Badge = ({ number, kind, className }: { number: number; kind: keyof Counts; className?: string }) => number > 0 && (
  <span className={cn("grid h-5 min-w-5 place-items-center rounded-full bg-amber-200 px-1.5 text-xs font-bold tabular-nums text-amber-950", className)}>
    {number > 99 ? "99+" : number}<span className="sr-only"> {BADGE_WORDS[kind]}</span>
  </span>
);

function MenuLink({ place, counts, path, narrow, dark, onClick }: { place: Place; counts: Counts; path: string; narrow?: boolean; dark?: boolean; onClick?: () => void }) {
  const here = isAt(place, path), Icon = place.icon;
  const link = (
    <Link href={place.href} onClick={onClick} aria-current={here ? "page" : undefined}
      className={cn("relative flex h-11 items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors lg:h-10", narrow && "justify-center px-0", dark ? cn("focus-visible:outline-white", here ? "bg-primary font-semibold text-white" : "text-brand-100 hover:bg-white/10") : here ? "bg-brand-100 font-semibold text-brand-800" : "text-slate-700 hover:bg-slate-100")}>
      <Icon className="h-5 w-5 shrink-0" aria-hidden />
      <span className={narrow ? "sr-only" : "min-w-0 flex-1 truncate"}>{place.label}</span>
      {place.badge && <Badge number={counts[place.badge]} kind={place.badge} className={narrow ? "absolute right-0.5 top-0 h-4 min-w-4 px-1" : undefined} />}
    </Link>
  );
  return narrow ? <Tooltip><TooltipTrigger asChild>{link}</TooltipTrigger><TooltipContent side="right">{place.label}</TooltipContent></Tooltip> : link;
}

const Menu = ({ groups, ...rest }: { groups: Group[]; counts: Counts; path: string; narrow?: boolean; dark?: boolean; onClick?: () => void }) => (
  <div className="space-y-5">{groups.map((group, index) => (
    <div key={group.title ?? index}>
      {group.title && (rest.narrow ? <hr className={cn("mx-3 mb-3", rest.dark && "border-white/20")} /> : <p className={cn("mb-1 px-3 text-[13px]", rest.dark ? "text-brand-300" : "font-semibold text-muted-foreground")}>{group.title}</p>)}
      <ul className="space-y-0.5">{group.places.map((place) => <li key={place.label}><MenuLink place={place} {...rest} /></li>)}</ul>
    </div>
  ))}</div>
);

const NARROW = "crest-menu-narrow";

function Shell({ role, children }: { role: string; children: ReactNode }) {
  const [path] = useLocation();
  const access = useAccess(), counts = useCounts(), groups = menuFor(role, access);
  const [narrow, setNarrow] = useState(() => localStorage.getItem(NARROW) === "1");
  const [more, setMore] = useState(false);
  const content = useRef<HTMLDivElement>(null), back = useRef(false), first = useRef(true);

  // Start new pages at the top and tell screen readers where they are. Going back keeps the old position.
  useEffect(() => {
    const onBack = () => { back.current = true; };
    window.addEventListener("popstate", onBack);
    return () => window.removeEventListener("popstate", onBack);
  }, []);
  useEffect(() => {
    setMore(false);
    if (first.current) { first.current = false; return; }
    if (!back.current) window.scrollTo(0, 0);
    back.current = false;
    content.current?.focus({ preventScroll: true });
  }, [path]);

  const toggle = () => { localStorage.setItem(NARROW, narrow ? "0" : "1"); setNarrow(!narrow); };
  const tabs = groups[0].places.filter((place) => place.label !== "Maintenance");
  const rest = [{ ...groups[0], places: groups[0].places.filter((place) => place.label === "Maintenance") }, ...groups.slice(1)].filter((group) => group.places.length);
  const inMore = !tabs.some((place) => isAt(place, path));
  return (
    <div className="shell min-h-dvh">
      <a href="#content" className="sr-only z-50 rounded-md bg-primary px-4 py-3 text-sm font-semibold text-white focus:not-sr-only focus:fixed focus:left-3 focus:top-3">Skip to content</a>

      <aside className={cn("fixed inset-y-0 left-0 z-20 hidden flex-col bg-brand-900 text-white lg:flex print:!hidden", narrow ? "w-[72px]" : "w-[248px]")}>
        <div className={cn("flex h-[76px] shrink-0 items-center gap-3 px-5", narrow && "justify-center px-0")}>
          <img src={CowrisLogo} alt="" className="h-9 w-9 rounded-lg" />{!narrow && <span className="text-[19px] font-bold tracking-tight">CrestManager</span>}
        </div>
        <nav aria-label="Main" className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 pt-1"><Menu groups={groups} counts={counts} path={path} narrow={narrow} dark /></nav>
        <div className="border-t border-white/15 p-3">
          <button type="button" onClick={toggle} aria-expanded={!narrow} className={cn("flex h-10 w-full items-center gap-3 rounded-md px-3 text-sm font-medium text-brand-100 hover:bg-white/10 focus-visible:outline-white", narrow && "justify-center px-0")}>
            {narrow ? <PanelLeftOpen className="h-5 w-5" aria-hidden /> : <PanelLeftClose className="h-5 w-5" aria-hidden />}<span className={narrow ? "sr-only" : ""}>{narrow ? "Widen menu" : "Narrow menu"}</span>
          </button>
        </div>
      </aside>

      <div className={cn("print:!pl-0", narrow ? "lg:pl-[72px]" : "lg:pl-[248px]")}>
        <AppStatus />
        <div id="content" ref={content} tabIndex={-1} className="!outline-none">{children}</div>
      </div>

      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 border-t bg-card pb-[env(safe-area-inset-bottom)] lg:hidden print:hidden">
        <ul className="mx-auto flex max-w-xl">
          {tabs.map((place) => {
            const here = isAt(place, path), Icon = place.icon;
            return <li key={place.label} className="min-w-0 flex-1"><Link href={place.href} aria-current={here ? "page" : undefined} className={cn("relative flex h-16 flex-col items-center justify-center gap-1 text-xs focus-visible:-outline-offset-2", here ? "font-semibold text-brand-700" : "font-medium text-slate-600")}>
              <span className={cn("grid h-7 w-12 place-items-center rounded-full transition-colors", here && "bg-brand-100")}><Icon className="h-5 w-5" aria-hidden /></span>{place.label}
              {place.badge && <Badge number={counts[place.badge]} kind={place.badge} className="absolute left-1/2 top-1 ml-1.5 h-4 min-w-4 px-1" />}
            </Link></li>;
          })}
          {rest.length > 0 && <li className="min-w-0 flex-1"><button type="button" aria-haspopup="dialog" aria-expanded={more} onClick={() => setMore(true)} className={cn("relative flex h-16 w-full flex-col items-center justify-center gap-1 text-xs focus-visible:-outline-offset-2", inMore ? "font-semibold text-brand-700" : "font-medium text-slate-600")}>
            <span className={cn("grid h-7 w-12 place-items-center rounded-full", inMore && "bg-brand-100")}><Ellipsis className="h-5 w-5" aria-hidden /></span>More
            <Badge number={counts.repairs} kind="repairs" className="absolute left-1/2 top-1 ml-1.5 h-4 min-w-4 px-1" />
          </button></li>}
        </ul>
      </nav>
      <Panel open={more} onClose={() => setMore(false)} title="More"><nav aria-label="More"><Menu groups={rest} counts={counts} path={path} onClick={() => setMore(false)} /></nav></Panel>
    </div>
  );
}

/** The menu around every manager and landlord page. Other people's pages bring their own. */
export function AppShell({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [path] = useLocation();
  const outside = ["/auth", "/forgot-password", "/reset-password", "/apply"].includes(path);
  return user && usesShell(user.role) && !outside ? <Shell role={user.role}>{children}</Shell> : <><AppStatus />{children}</>;
}
