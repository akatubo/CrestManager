import { useId, useState } from "react";
import { AlertTriangle, ImagePlus, X } from "lucide-react";
import { cn } from "@/lib/utils";

const MAX_BYTES = 5 * 1024 * 1024;

/** Choose photos from the camera or gallery. Whoever uses it holds the list, so a removed photo is really gone. */
export function PhotoPicker({ files, onChange, max, label = "Add photos", hint, disabled }: { files: File[]; onChange: (files: File[]) => void; max: number; label?: string; hint?: string; disabled?: boolean }) {
  const id = useId();
  const [problems, setProblems] = useState<string[]>([]), [over, setOver] = useState(false);
  const full = files.length >= max;
  const add = (chosen: FileList | null) => {
    const good: File[] = [], bad: string[] = [];
    for (const file of Array.from(chosen ?? [])) {
      if (!file.type.startsWith("image/")) bad.push(`${file.name} isn't a photo.`);
      else if (file.size > MAX_BYTES) bad.push(`${file.name} is larger than 5 MB.`);
      else if (files.length + good.length >= max) { bad.push(`You can add up to ${max} photos.`); break; }
      else good.push(file);
    }
    setProblems(bad);
    if (good.length) onChange([...files, ...good]);
  };
  return (
    <div className="space-y-3">
      <label htmlFor={id} onDragOver={(event) => { event.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(event) => { event.preventDefault(); setOver(false); if (!disabled && !full) add(event.dataTransfer.files); }}
        className={cn("flex min-h-14 cursor-pointer items-center gap-3 rounded-lg border border-dashed border-input p-3 text-sm transition-colors hover:bg-slate-50 focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2", over && "bg-brand-50", (disabled || full) && "cursor-not-allowed opacity-50")}>
        <input id={id} type="file" accept="image/*" multiple={max > 1} disabled={disabled || full} aria-describedby={`${id}-hint`} className="sr-only" onChange={(event) => { add(event.target.files); event.target.value = ""; }} />
        <ImagePlus className="h-5 w-5 shrink-0 text-primary" aria-hidden />
        <span><span className="font-semibold text-primary">{label}</span><span id={`${id}-hint`} className="block text-muted-foreground">{hint ?? `Up to ${max}, 5 MB each`}</span></span>
      </label>
      {problems.length > 0 && <div role="alert" className="flex items-start gap-1.5 text-sm text-destructive"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /><div>{problems.map((problem) => <p key={problem} className="break-words">{problem}</p>)}</div></div>}
      {files.length > 0 && <ul className="divide-y rounded-lg border text-sm" aria-label="Chosen photos">{files.map((file, index) => <li key={`${file.name} ${index}`} className="flex items-center gap-3 pl-3">
        <span className="min-w-0 flex-1 truncate">{file.name}</span><span className="shrink-0 tabular-nums text-muted-foreground">{file.size < 1024 * 1024 ? `${Math.max(1, Math.round(file.size / 1024))} KB` : `${(file.size / 1024 / 1024).toFixed(1)} MB`}</span>
        <button type="button" disabled={disabled} aria-label={`Remove ${file.name}`} onClick={() => { setProblems([]); onChange(files.filter((_, other) => other !== index)); }} className="grid h-11 w-11 shrink-0 place-items-center text-slate-600 hover:text-foreground"><X className="h-4 w-4" aria-hidden /></button></li>)}</ul>}
    </div>
  );
}
