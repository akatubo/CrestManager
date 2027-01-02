import { useState, type ComponentProps } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Input } from "@/components/ui/input";

/** A password that can be checked before sending. Paste and password managers work as usual. */
export function PasswordInput({ what = "password", ...props }: Omit<ComponentProps<typeof Input>, "type"> & { what?: string }) {
  const [shown, setShown] = useState(false), Icon = shown ? EyeOff : Eye;
  return (
    <div className="relative">
      <Input {...props} type={shown ? "text" : "password"} className="pr-12" />
      <button type="button" aria-label={`${shown ? "Hide" : "Show"} ${what}`} onClick={() => setShown(!shown)} className="absolute right-0 top-0 grid h-full w-11 place-items-center rounded-md text-slate-600 hover:text-foreground"><Icon className="h-5 w-5" aria-hidden /></button>
    </div>
  );
}
