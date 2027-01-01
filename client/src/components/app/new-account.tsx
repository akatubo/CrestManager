import type { ReactNode } from "react";
import { CheckCircle2, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";

/** After an account is made for someone. Their one-time password stays on screen until the person leaves. */
export function NewAccount({ title, name, email, emailed, password, children, actions }: { title: string; name: string; email: string; emailed: boolean; password?: string; children?: ReactNode; actions: ReactNode }) {
  const { toast } = useToast();
  const copy = () => navigator.clipboard.writeText(password!).then(() => toast({ title: "Password copied" }), () => toast({ title: "Couldn't copy. Select the password and copy it.", variant: "destructive" }));
  return (
    <section role="status" className="space-y-4 rounded-xl border bg-card p-5">
      <div className="flex items-start gap-3"><CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-green-700" aria-hidden /><h2 className="min-w-0 break-words text-lg font-semibold">{title}</h2></div>
      {(password || emailed) && (emailed ? <p className="break-words text-sm">We emailed the sign-in details to <strong>{email}</strong>.</p> : <div className="space-y-2 text-sm">
        <p>The email couldn't be sent, so give {name} these details yourself. <strong>This password is shown only once.</strong></p>
        <dl className="rounded-lg bg-slate-100 p-3"><div className="flex flex-wrap gap-x-2"><dt className="text-muted-foreground">Email</dt><dd className="break-all font-medium">{email}</dd></div>
          <div className="mt-1 flex items-center justify-between gap-2"><div className="min-w-0"><dt className="text-muted-foreground">One-time password</dt><dd className="select-all break-all font-mono text-base font-semibold">{password}</dd></div><Button size="sm" variant="outline" onClick={copy}><Copy aria-hidden />Copy</Button></div></dl></div>)}
      {children}
      <div className="flex flex-wrap gap-2">{actions}</div>
    </section>
  );
}
