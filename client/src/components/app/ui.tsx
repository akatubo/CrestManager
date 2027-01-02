import { useEffect, useId, useRef, useState, type ComponentProps, type FormEvent, type ReactNode } from "react";
import { AlertTriangle, Ban, CheckCircle2, ChevronRight, CircleDashed, Clock, Info, Search, WifiOff, X, type LucideIcon } from "lucide-react";
import { Link } from "wouter";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { useAppState } from "@/lib/pwa";

// ------------------------------------------------------------
// Status
// ------------------------------------------------------------

export type Tone = "good" | "due" | "bad" | "quiet" | "info";
const TONES: Record<Tone, { className: string; icon: LucideIcon }> = {
  good: { className: "bg-green-100 text-green-700", icon: CheckCircle2 },
  due: { className: "bg-amber-100 text-amber-700", icon: Clock },
  bad: { className: "bg-red-100 text-red-700", icon: AlertTriangle },
  quiet: { className: "bg-slate-200 text-slate-600", icon: CircleDashed },
  info: { className: "bg-brand-100 text-brand-700", icon: Info },
};
export function Status({ tone, icon, children, className }: { tone: Tone; icon?: LucideIcon; children: ReactNode; className?: string }) {
  const Icon = icon ?? TONES[tone].icon;
  return <span className={cn("inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold", TONES[tone].className, className)}><Icon className="h-3.5 w-3.5" aria-hidden />{children}</span>;
}
export { Ban as CancelledIcon };

// ------------------------------------------------------------
// Page pieces
// ------------------------------------------------------------

/** The header uses this too, so a page's title always lines up with what is under it. */
export const pageWidth = "mx-auto w-full max-w-[1240px] px-4 md:px-6 lg:px-8";

/** `className` can narrow what is inside, such as a form. It stays lined up on the left. */
export const Page = ({ children, className }: { children: ReactNode; className?: string }) =>
  <main className={cn(pageWidth, "py-5 pb-nav lg:pt-2 print:p-0")}><div className={cn("space-y-6", className)}>{children}</div></main>;

/** A titled white panel. Rows inside it are divided by lines, not boxes. */
export function Section({ title, note, action, children, className, flush }: { title?: ReactNode; note?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) {
  const id = useId();
  return (
    <section aria-labelledby={title ? id : undefined} className={cn("min-w-0 overflow-hidden rounded-xl border bg-card", className)}>
      {title && <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b px-4 py-2.5">
        <div className="min-w-0"><h2 id={id} className="text-[17px] leading-snug">{title}</h2>{note && <p className="text-sm text-muted-foreground">{note}</p>}</div>
        {action}
      </div>}
      {flush ? children : <div className="p-4">{children}</div>}
    </section>
  );
}

export const TextLink = ({ href, children, className }: { href: string; children: ReactNode; className?: string }) =>
  <Link href={href} className={cn("inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary underline-offset-4 hover:underline lg:min-h-9", className)}>{children}</Link>;

/** One line of a list that opens something. */
export function LinkRow({ href, children, label, className }: { href: string; children: ReactNode; label?: string; className?: string }) {
  return (
    <Link href={href} aria-label={label} className={cn("flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-slate-50 focus-visible:-outline-offset-2 active:bg-slate-100", className)}>
      <div className="min-w-0 flex-1">{children}</div><ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
    </Link>
  );
}

/** The parts of a section of the app. They wrap rather than scroll sideways. */
export const PageTabs = ({ label, tabs }: { label: string; tabs: { href: string; label: string; here: boolean; number?: number }[] }) => tabs.length < 2 ? null : (
  <nav aria-label={label} className="-mt-2 border-b print:hidden"><ul className="flex flex-wrap">
    {tabs.map(({ href, label, here, number }) => <li key={href}><Link href={href} aria-current={here ? "page" : undefined}
      className={cn("-mb-px flex h-11 items-center gap-1.5 border-b-2 px-2.5 text-sm sm:px-4", here ? "border-primary font-semibold text-brand-800" : "border-transparent font-medium text-slate-600 hover:text-foreground")}>
      {label}{!!number && <span className="rounded-full bg-amber-100 px-1.5 text-xs font-semibold text-amber-700">{number}</span>}</Link></li>)}
  </ul></nav>
);

/** Names and values, such as a tenant's details. */
export const Facts = ({ items, className }: { items: (readonly [string, ReactNode] | false | null | undefined)[]; className?: string }) => (
  <dl className={cn("divide-y text-sm", className)}>
    {items.map((item) => item && <div key={item[0]} className="flex items-baseline justify-between gap-4 py-2.5"><dt className="shrink-0 text-muted-foreground">{item[0]}</dt><dd className="min-w-0 break-words text-right font-medium tabular-nums">{item[1]}</dd></div>)}
  </dl>
);

// ------------------------------------------------------------
// Loading, empty, error and offline
// ------------------------------------------------------------

export const RowsLoading = ({ rows = 3 }: { rows?: number }) => (
  <div role="status" aria-label="Loading" className="divide-y">
    {Array.from({ length: rows }, (_, index) => <div key={index} className="flex items-center justify-between gap-6 px-4 py-4"><div className="flex-1 space-y-2"><Skeleton className="h-4 w-2/5" /><Skeleton className="h-3 w-3/5" /></div><Skeleton className="h-4 w-20" /></div>)}
  </div>
);

export function Empty({ title, children, icon: Icon = CheckCircle2, action }: { title: string; children?: ReactNode; icon?: LucideIcon; action?: ReactNode }) {
  return (
    <div className="px-6 py-10 text-center">
      <Icon className="mx-auto h-8 w-8 text-slate-400" aria-hidden />
      <p className="mt-3 font-semibold">{title}</p>
      {children && <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">{children}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

type Loadable = { isLoading: boolean; isError: boolean; error: unknown; refetch: () => unknown; isFetching?: boolean };

/** What to show when something could not load. Never let it look like there is nothing there. */
export function LoadError({ queries, what }: { queries: Loadable[]; what: string }) {
  const { online } = useAppState();
  const failed = queries.filter((query) => query.isError), busy = failed.some((query) => query.isFetching);
  const Icon = online ? AlertTriangle : WifiOff;
  const reason = failed[0]?.error instanceof Error && !/fetch|network|load failed/i.test(failed[0].error.message) ? failed[0].error.message : null;
  return (
    <div role="alert" className="px-6 py-10 text-center">
      <Icon className="mx-auto h-8 w-8 text-amber-700" aria-hidden />
      <p className="mt-3 font-semibold">{online ? `We couldn't load ${what}` : "You're offline"}</p>
      <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">{online ? reason ?? "Your connection may be weak. Nothing has been lost." : `Connect to the internet to see ${what}.`}</p>
      <Button variant="outline" className="mt-4" disabled={busy} onClick={() => failed.forEach((query) => query.refetch())}>{busy ? "Trying…" : "Try again"}</Button>
    </div>
  );
}

/** Loading, then an error with a retry, then the content. */
export function Loaded({ queries, what, rows, children }: { queries: Loadable[]; what: string; rows?: number; children: ReactNode }) {
  if (queries.some((query) => query.isError)) return <LoadError queries={queries} what={what} />;
  if (queries.some((query) => query.isLoading)) return <RowsLoading rows={rows} />;
  return <>{children}</>;
}

// ------------------------------------------------------------
// Searching and filtering
// ------------------------------------------------------------

export function SearchBox({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (value: string) => void; placeholder?: string }) {
  return (
    <div className="relative min-w-0 flex-1 basis-full sm:basis-64">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden />
      <Input type="search" aria-label={label} placeholder={placeholder ?? label} value={value} onChange={(event) => onChange(event.target.value)} className="pl-9 [&::-webkit-search-cancel-button]:hidden" />
      {value && <button type="button" aria-label="Clear search" onClick={() => onChange("")} className="absolute right-0 top-0 grid h-full w-11 place-items-center text-slate-500 hover:text-foreground"><X className="h-4 w-4" /></button>}
    </div>
  );
}

/** One choice from a few, with how many each holds. They wrap rather than scroll sideways. */
export function Choices<T extends string>({ label, options, value, onChange }: { label: string; options: readonly (readonly [T, string, number?])[]; value: T; onChange: (value: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map(([id, text, number]) => (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}
          className={cn("inline-flex h-11 items-center gap-1.5 rounded-full border px-4 text-sm font-medium transition-colors lg:h-9 lg:px-3", value === id ? "border-primary bg-brand-100 text-brand-800" : "bg-card text-slate-700 hover:bg-slate-100")}>
          {text}{number !== undefined && <span className={cn("tabular-nums", value === id ? "text-brand-700" : "text-muted-foreground")}>{number}</span>}
        </button>
      ))}
    </div>
  );
}

export const selectClass = "flex h-11 w-full min-w-0 rounded-md border border-input bg-card px-3 py-2 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-50 aria-[invalid=true]:border-destructive lg:h-10 lg:text-sm";

/** Shown only when there is more than one to choose between. */
export function PropertyFilter({ properties, value, onChange }: { properties: { id: string; name: string }[]; value: string; onChange: (id: string) => void }) {
  if (properties.length < 2) return null;
  return (
    <select aria-label="Property" className={cn(selectClass, "flex-1 basis-32 sm:w-64 sm:flex-none")} value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">All properties</option>
      {properties.map((property) => <option key={property.id} value={property.id}>{property.name}</option>)}
    </select>
  );
}

// ------------------------------------------------------------
// Forms
// ------------------------------------------------------------

/** A labelled field with its hint and error tied to it for screen readers. */
export function Field({ label, hint, error, optional, children }: { label: string; hint?: ReactNode; error?: string | false; optional?: boolean; children: (props: { id: string; "aria-describedby"?: string; "aria-invalid"?: true }) => ReactNode }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">{label}{optional && <span className="font-normal text-muted-foreground"> (optional)</span>}</label>
      {children({ id, ...(error ? { "aria-describedby": `${id}-error`, "aria-invalid": true as const } : hint ? { "aria-describedby": `${id}-hint` } : {}) })}
      {error ? <p id={`${id}-error`} role="alert" className="mt-1.5 flex items-start gap-1.5 text-sm text-destructive"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{error}</p>
        : hint ? <p id={`${id}-hint`} className="mt-1.5 text-sm text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

/** A ₦ amount. Shows commas while typing and hands back a plain number as text. `problem` stops the form being sent. */
export function MoneyInput({ value, onChange, problem = "", ...props }: Omit<ComponentProps<typeof Input>, "value" | "onChange"> & { value: string; onChange: (value: string) => void; problem?: string }) {
  // Saved amounts come back as 60000.00. Nobody writes the .00.
  const [whole, kobo] = value.replace(/\.00$/, "").split(".");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.setCustomValidity(problem), [problem]);
  return (
    <div className="relative">
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden>₦</span>
      <Input {...props} ref={input} inputMode="decimal" autoComplete="off" className="pl-8 tabular-nums" value={`${whole.replace(/\B(?=(\d{3})+$)/g, ",")}${kobo !== undefined ? `.${kobo}` : ""}`}
        onChange={(event) => { const next = event.target.value.replace(/[₦,\s]/g, ""); if (/^\d{0,12}(\.\d{0,2})?$/.test(next)) onChange(next); }} />
    </div>
  );
}

/** Why the last save failed. What was typed stays where it is. */
export const SaveError = ({ error }: { error: Error | null }) => error && (
  <p role="alert" className="flex items-start gap-2 rounded-lg bg-red-100 p-3 text-sm text-red-700"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /><span>Not saved. {/fetch|network|load failed/i.test(error.message) ? "Check your connection and try again. What you entered is still here." : error.message}</span></p>
);

// ------------------------------------------------------------
// Panels and questions
// ------------------------------------------------------------

/** Goes back to the button that opened a panel, or to the page if that button has gone. */
function useReturnFocus() {
  const opener = useRef<Element | null>(null);
  return {
    onOpenAutoFocus: () => { opener.current = document.activeElement; },
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      const back = opener.current instanceof HTMLElement && opener.current.isConnected && opener.current !== document.body ? opener.current : document.getElementById("content");
      back?.focus({ preventScroll: true });
    },
  };
}

/** Slides up from the bottom on phones and in from the right on wider screens. */
export function Panel({ open, onClose, title, description, children, footer, className }: { open: boolean; onClose: () => void; title: string; description?: ReactNode; children: ReactNode; footer?: ReactNode; className?: string }) {
  const focus = useReturnFocus();
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent side="bottom" {...focus} {...(description ? {} : { "aria-describedby": undefined })}
        className={cn("flex max-h-[92dvh] flex-col gap-0 rounded-t-2xl bg-card p-0 [&>button]:right-2 [&>button]:top-2 [&>button]:grid [&>button]:h-11 [&>button]:w-11 [&>button]:place-items-center sm:inset-y-0 sm:left-auto sm:right-0 sm:h-full sm:max-h-none sm:w-[440px] sm:rounded-l-2xl sm:rounded-tr-none sm:border-l sm:border-t-0 sm:data-[state=closed]:slide-out-to-right sm:data-[state=open]:slide-in-from-right", className)}>
        <div className="border-b py-4 pl-5 pr-14"><SheetTitle className="text-lg font-bold">{title}</SheetTitle>{description && <SheetDescription className="mt-0.5 text-sm text-muted-foreground">{description}</SheetDescription>}</div>
        <div className="min-h-0 flex-1 overflow-y-auto p-5">{children}</div>
        {footer && <div className="flex flex-wrap gap-2 border-t p-4 pb-[max(1rem,env(safe-area-inset-bottom))] print:hidden [&>*]:flex-1">{footer}</div>}
      </SheetContent>
    </Sheet>
  );
}

export type Question = {
  title: string; body?: ReactNode; facts?: (readonly [string, ReactNode] | false)[]; confirm: string; danger?: boolean;
  /** Ask why. The answer is passed to `run`. */
  reason?: { label: string; hint?: string; optional?: boolean; /** Fewest characters. Usually 3. */ min?: number };
};

/**
 * Asks before money moves or something is undone, naming exactly what is
 * affected. Stays open, with what was typed, if saving fails.
 */
export function Confirm({ question, pending, error, onClose, run }: { question: Question | null; pending: boolean; error: Error | null; onClose: () => void; run: (reason?: string) => void }) {
  const [reason, setReason] = useState(""), [tried, setTried] = useState(false);
  // Keeps the words on screen while the dialog fades out.
  const [shown, setShown] = useState(question), focus = useReturnFocus();
  useEffect(() => { if (question) { setShown(question); setReason(""); setTried(false); } }, [question]);
  const missing = !!shown?.reason && !shown.reason.optional && reason.trim().length < (shown.reason.min ?? 3);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    // A question can be asked from inside another form, which must not be sent too.
    event.stopPropagation();
    setTried(true);
    if (!missing) run(shown?.reason ? reason.trim() || undefined : undefined);
  };
  return (
    <AlertDialog open={!!question} onOpenChange={(next) => !next && !pending && onClose()}>
      <AlertDialogContent {...focus} className="max-h-[92dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-xl bg-card p-5">
        {shown && <form onSubmit={submit} className="space-y-4">
          <div><AlertDialogTitle className="text-lg font-bold">{shown.title}</AlertDialogTitle>
            <AlertDialogDescription className={shown.body ? "mt-1 text-sm text-muted-foreground" : "sr-only"}>{shown.body ?? "Check the details, then confirm or go back."}</AlertDialogDescription></div>
          {shown.facts && <Facts items={shown.facts} className="rounded-lg bg-slate-100 px-3" />}
          {shown.reason && <Field label={shown.reason.label} optional={shown.reason.optional} hint={shown.reason.hint} error={tried && missing && `Write a few words to explain${shown.reason.min ? `, at least ${shown.reason.min} characters` : ""}.`}>{(props) => <Textarea {...props} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} />}</Field>}
          <SaveError error={error} />
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel className="mt-0" disabled={pending}>Go back</AlertDialogCancel>
            <Button type="submit" variant={shown.danger ? "destructive" : "default"} disabled={pending}>{pending ? "Saving…" : shown.confirm}</Button>
          </div>
        </form>}
      </AlertDialogContent>
    </AlertDialog>
  );
}
