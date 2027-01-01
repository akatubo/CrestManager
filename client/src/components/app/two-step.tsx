import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Copy, ShieldCheck, Smartphone } from "lucide-react";
import { PasswordInput } from "@/components/app/password-input";
import { Field, Loaded, SaveError, Section, Status } from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { showFirstProblem } from "@/lib/forms";
import { isPhone } from "@/lib/pwa";
import { apiRequest, queryClient } from "@/lib/queryClient";

type State = { on: boolean; recoveryCodesLeft: number };
type Setup = { key: string; link: string };
const post = async (step: string, body: object) => (await apiRequest("POST", `/api/two-factor/${step}`, body)).json();

function CopyButton({ text, what }: { text: string; what: string }) {
  const { toast } = useToast();
  return <Button type="button" size="sm" variant="outline" onClick={() => navigator.clipboard.writeText(text).then(() => toast({ title: `${what} copied` }), () => toast({ title: "Couldn't copy. Select the text and copy it.", variant: "destructive" }))}><Copy aria-hidden />Copy</Button>;
}

/** A code from an authenticator app, asked for after the password. */
export function TwoStep() {
  const { toast } = useToast(), state = useQuery<State>({ queryKey: ["/api/two-factor"] });
  const [step, setStep] = useState<"rest" | "password" | "app" | "codes" | "off">("rest"), [password, setPassword] = useState(""), [code, setCode] = useState(""), [tried, setTried] = useState(false);
  const [setup, setSetup] = useState<Setup | null>(null), [codes, setCodes] = useState<string[]>([]);
  const move = (to: typeof step) => { setStep(to); setPassword(""); setCode(""); setTried(false); [begin, confirm, end].forEach((action) => action.reset()); };
  const begin = useMutation({ mutationFn: (): Promise<Setup> => post("setup", { password }), onSuccess: (result) => { setSetup(result); move("app"); } });
  const confirm = useMutation({ mutationFn: (): Promise<{ recoveryCodes: string[] }> => post("confirm", { code }), onSuccess: (result) => { setCodes(result.recoveryCodes); setSetup(null); move("codes"); void queryClient.invalidateQueries({ queryKey: ["/api/two-factor"] }); } });
  const end = useMutation({ mutationFn: () => post("off", { password, code }), onSuccess: () => { move("rest"); void queryClient.invalidateQueries({ queryKey: ["/api/two-factor"] }); toast({ title: "Two-step sign-in is off" }); } });

  const needsPassword = step === "password" || step === "off", needsCode = step === "app" || step === "off", action = step === "password" ? begin : step === "app" ? confirm : end;
  const wrong = { password: needsPassword && !password && "Enter your password.", code: needsCode && !code.trim() && "Enter the code." };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setTried(true);
    if (wrong.password || wrong.code) showFirstProblem(event); else action.mutate();
  };
  const passwordField = <Field label="Your password" error={tried && wrong.password}>{(props) => <PasswordInput {...props} autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />}</Field>;
  const codeField = (label: string, hint?: string) => <Field label={label} hint={hint} error={tried && wrong.code}>{(props) => <Input {...props} className="max-w-56 tabular-nums tracking-widest" autoComplete="one-time-code" inputMode={step === "app" ? "numeric" : "text"} autoCapitalize="none" maxLength={20} value={code} onChange={(event) => setCode(event.target.value)} />}</Field>;
  const buttons = (words: string, busy: string, danger = false) => <><SaveError error={action.error} /><div className="flex flex-wrap gap-2"><Button type="submit" variant={danger ? "destructive" : "default"} disabled={action.isPending}>{action.isPending ? busy : words}</Button><Button type="button" variant="ghost" disabled={action.isPending} onClick={() => move("rest")}>Cancel</Button></div></>;

  return (
    <Section title="Two-step sign-in" note="Asks for a code from your phone as well as your password." action={state.data && <Status tone={state.data.on ? "good" : "quiet"}>{state.data.on ? "On" : "Off"}</Status>}>
      <Loaded queries={[state]} what="your sign-in settings" rows={1}>
        {step === "rest" && (state.data?.on ? <div className="space-y-3">
          <p className="text-sm">{state.data.recoveryCodesLeft} of 8 recovery codes left.{state.data.recoveryCodesLeft < 3 && " Turn this off and on again to get new ones."}</p>
          <Button variant="outline" onClick={() => move("off")}>Turn off</Button></div>
          : <div className="space-y-3"><p className="text-sm text-muted-foreground">If someone learns your password, they still can't sign in. You need a free authenticator app, such as Google Authenticator or Microsoft Authenticator.</p><Button variant="outline" onClick={() => move("password")}><ShieldCheck aria-hidden />Set up</Button></div>)}

        {step === "password" && <form noValidate className="space-y-4" onSubmit={submit}>{passwordField}{buttons("Continue", "Checking…")}</form>}

        {step === "app" && setup && <form noValidate className="space-y-4" onSubmit={submit}>
          <ol className="list-decimal space-y-4 pl-5 text-sm">
            <li>Install an authenticator app on your phone, if you don't have one.</li>
            <li><span>{isPhone ? "Open it with this button, or add an account in the app and paste this key." : "In the app, add an account, choose to enter a setup key, and type this in. Use CrestManager as the account name."}</span>
              {isPhone && <span className="mt-2 block"><Button asChild variant="outline"><a href={setup.link}><Smartphone aria-hidden />Open my app</a></Button></span>}
              <span className="mt-2 flex flex-wrap items-center gap-3 rounded-lg bg-slate-100 p-3"><span className="min-w-0 flex-1 basis-52 select-all break-words font-mono text-base font-semibold">{setup.key.match(/.{1,4}/g)!.join(" ")}</span><CopyButton text={setup.key} what="Key" /></span></li>
            <li>Enter the 6-digit code the app shows.</li>
          </ol>
          {codeField("Code from the app")}{buttons("Turn on", "Checking…")}
        </form>}

        {step === "codes" && <div className="space-y-4" role="status">
          <p className="text-sm"><strong>Two-step sign-in is on.</strong> Save these recovery codes somewhere safe. Each one signs you in once if you lose your phone. <strong>They won't be shown again.</strong></p>
          <ul className="grid grid-cols-2 gap-2 rounded-lg bg-slate-100 p-3 font-mono font-semibold">{codes.map((item) => <li key={item} className="select-all">{item}</li>)}</ul>
          <div className="flex flex-wrap gap-2"><CopyButton text={codes.join("\n")} what="Recovery codes" /><Button size="sm" onClick={() => { setCodes([]); move("rest"); }}>I've saved them</Button></div>
        </div>}

        {step === "off" && <form noValidate className="space-y-4" onSubmit={submit}><p className="text-sm">Your password will be enough to sign in again.</p>{passwordField}{codeField("Code", "From your authenticator app, or a recovery code.")}{buttons("Turn off", "Turning off…", true)}</form>}
      </Loaded>
    </Section>
  );
}
