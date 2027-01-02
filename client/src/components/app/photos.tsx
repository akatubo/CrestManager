import { useState } from "react";
import { ChevronLeft, ChevronRight, ImageOff, X } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

function Picture({ src, alt, className }: { src: string; alt: string; className: string }) {
  const [broken, setBroken] = useState(false);
  return broken ? <span className={`grid place-items-center bg-slate-200 text-slate-600 ${className}`}><ImageOff className="h-5 w-5" aria-hidden /><span className="sr-only">{alt} didn't load</span></span>
    : <img src={src} alt={alt} loading="lazy" decoding="async" onError={() => setBroken(true)} className={className} />;
}

/** Small pictures that open large. With `onRemove`, each has its own button to take it away. */
export function Photos({ urls, of, onRemove, single }: { urls: string[]; of: string; onRemove?: (url: string) => void; /** One picture that fills its space. */ single?: boolean }) {
  const [at, setAt] = useState<number | null>(null);
  const move = (by: number) => setAt((now) => now === null ? null : (now + by + urls.length) % urls.length);
  return <>
    <ul className={single ? "grid" : "grid grid-cols-2 gap-3 sm:grid-cols-4"}>
      {urls.map((url, index) => <li key={url} className="relative">
        <button type="button" aria-label={`Open photo ${index + 1} of ${of}`} onClick={() => setAt(index)} className="block w-full overflow-hidden rounded-lg border"><Picture src={url} alt={`${of}, photo ${index + 1}`} className="aspect-[4/3] w-full object-cover" /></button>
        {onRemove && <button type="button" aria-label={`Remove photo ${index + 1}`} onClick={() => onRemove(url)} className="absolute right-1 top-1 grid h-11 w-11 place-items-center rounded-full border bg-card text-slate-700 hover:bg-red-100 hover:text-red-700"><X className="h-4 w-4" aria-hidden /></button>}
      </li>)}
    </ul>
    <Dialog open={at !== null} onOpenChange={(open) => !open && setAt(null)}>
      <DialogContent aria-describedby={undefined} className="w-[calc(100%-1rem)] max-w-3xl rounded-xl bg-card p-4" onKeyDown={(event) => { if (event.key === "ArrowLeft") move(-1); if (event.key === "ArrowRight") move(1); }}>
        <DialogTitle className="pr-10 text-base font-semibold">{of}{urls.length > 1 && at !== null && <span className="font-normal text-muted-foreground"> · {at + 1} of {urls.length}</span>}</DialogTitle>
        {at !== null && urls[at] && <Picture key={urls[at]} src={urls[at]} alt={`${of}, photo ${at + 1}`} className="max-h-[70dvh] min-h-40 w-full rounded-lg object-contain" />}
        {urls.length > 1 && <div className="flex justify-between"><Button variant="outline" onClick={() => move(-1)}><ChevronLeft aria-hidden />Previous</Button><Button variant="outline" onClick={() => move(1)}>Next<ChevronRight aria-hidden /></Button></div>}
      </DialogContent>
    </Dialog>
  </>;
}
