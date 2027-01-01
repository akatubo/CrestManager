import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { showTime } from "@/lib/format";
import { refresh, useFreshness } from "@/lib/freshness";
import { useAppState } from "@/lib/pwa";
import { cn } from "@/lib/utils";

/** "just now", "5 min ago", then the time itself. */
const ago = (at: number) => {
  const minutes = Math.floor((Date.now() - at) / 60_000);
  return minutes < 1 ? "just now" : minutes < 60 ? `${minutes} min ago` : `at ${showTime(new Date(at))}`;
};

/** How old the figures on this page are, and a button to fetch them again. */
export function Updated({ className }: { className?: string }) {
  const { at, busy } = useFreshness(), { online } = useAppState(), [, tick] = useState(0);
  useEffect(() => { const timer = setInterval(() => tick((n) => n + 1), 20_000); return () => clearInterval(timer); }, []);
  if (!at) return null;
  return (
    <div className={cn("flex items-center gap-1 text-sm text-muted-foreground print:hidden", className)}>
      <span>Updated {ago(at)}</span>
      <Button size="icon" variant="ghost" aria-label={busy ? "Refreshing" : "Refresh"} disabled={busy || !online} onClick={() => void refresh()}><RefreshCw className={cn(busy && "motion-safe:animate-spin")} aria-hidden /></Button>
    </div>
  );
}
