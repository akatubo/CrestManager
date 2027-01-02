import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation } from "wouter";
import { AlertTriangle } from "lucide-react";
import { PasswordInput } from "@/components/app/password-input";
import { Field } from "@/components/app/ui";
import { SignedOut } from "@/components/layout/signed-out";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/use-auth";
import { isEmail, showFirstProblem } from "@/lib/forms";

const Problem = ({ error }: { error: Error | null }) => error && <p role="alert" className="flex items-start gap-2 rounded-lg bg-red-100 p-3 text-sm text-red-700"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /><span>{/fetch|network|load failed/i.test(error.message) ? "We couldn't connect. Check your internet and try again." : error.message}</span></p>;
const EMAIL = "Enter your full email address.";

function SignIn({ email, setEmail }: { email: string; setEmail: (email: string) => void }) {
  const { loginMutation } = useAuth();
  const [password, setPassword] = useState(""), [remember, setRemember] = useState(false), [tried, setTried] = useState(false);
  const [asking, setAsking] = useState(false), [code, setCode] = useState(""), [recovery, setRecovery] = useState(false);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setTried(true);
    if (!isEmail(email) || !password || (asking && !code.trim())) return showFirstProblem(event);
    loginMutation.mutate({ email: email.trim(), password, remember, ...(asking ? { code: code.trim() } : {}) }, { onSuccess: (result) => { if ("needsCode" in result) { setAsking(true); setTried(false); } } });
  };
  if (asking) return (
    <form noValidate onSubmit={submit} className="space-y-5">
      <Field key={String(recovery)} label={recovery ? "Recovery code" : "6-digit code"} hint={recovery ? "One of the codes you saved when you set this up. Each works once." : "Open your authenticator app to see it."} error={tried && !code.trim() && "Enter the code."}>{(props) => <Input {...props} autoFocus autoComplete="one-time-code" inputMode={recovery ? "text" : "numeric"} autoCapitalize="none" maxLength={20} className="tabular-nums tracking-widest" value={code} onChange={(event) => setCode(event.target.value)} />}</Field>
      <Problem error={loginMutation.error} />
      <Button type="submit" className="w-full" disabled={loginMutation.isPending}>{loginMutation.isPending ? "Signing in…" : "Sign in"}</Button>
      <div className="flex flex-wrap justify-between gap-x-4">{[[recovery ? "Use my app instead" : "Use a recovery code", () => { setRecovery(!recovery); setCode(""); setTried(false); loginMutation.reset(); }], ["Start again", () => { setAsking(false); setPassword(""); setCode(""); setTried(false); loginMutation.reset(); }]].map(([words, act]) => <button key={words as string} type="button" className="min-h-11 text-sm font-semibold text-primary underline-offset-4 hover:underline" onClick={act as () => void}>{words as string}</button>)}</div>
    </form>
  );
  return (
    <form noValidate onSubmit={submit} className="space-y-5">
      <Field label="Email" error={tried && !isEmail(email) && EMAIL}>{(props) => <Input {...props} type="email" autoComplete="username" autoCapitalize="none" value={email} onChange={(event) => setEmail(event.target.value)} />}</Field>
      <Field label="Password" error={tried && !password && "Enter your password."}>{(props) => <PasswordInput {...props} autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />}</Field>
      <label className="flex cursor-pointer items-start gap-3 py-1 text-sm"><input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-primary" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
        <span>Keep me signed in on this device<span className="block text-muted-foreground">For 30 days. Leave this off on a shared phone or computer.</span></span></label>
      <Problem error={loginMutation.error} />
      <Button type="submit" className="w-full" disabled={loginMutation.isPending}>{loginMutation.isPending ? "Signing in…" : "Sign in"}</Button>
      <p className="text-center"><Link href="/forgot-password" className="inline-flex min-h-11 items-center text-sm font-semibold text-primary underline-offset-4 hover:underline">Forgot your password?</Link></p>
    </form>
  );
}

function Join({ email, setEmail }: { email: string; setEmail: (email: string) => void }) {
  const { registerMutation } = useAuth();
  const [value, setValue] = useState({ name: "", phone: "", password: "", again: "" }), [tried, setTried] = useState(false);
  const set = (part: Partial<typeof value>) => setValue({ ...value, ...part });
  const wrong = { name: !value.name.trim() && "Enter your name.", email: !isEmail(email) && EMAIL, password: value.password.length < 8 && "Use at least 8 characters.", again: value.again !== value.password && "These passwords don't match." };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setTried(true);
    if (Object.values(wrong).some(Boolean)) return showFirstProblem(event);
    registerMutation.mutate({ name: value.name.trim(), email: email.trim(), phone: value.phone.trim(), password: value.password, role: "property_manager" });
  };
  return (
    <form noValidate onSubmit={submit} className="space-y-5">
      <p className="text-sm text-muted-foreground">This makes a property manager account. Landlords, tenants and maintenance staff are invited by their manager instead.</p>
      <Field label="Full name" error={tried && wrong.name}>{(props) => <Input {...props} autoComplete="name" value={value.name} onChange={(event) => set({ name: event.target.value })} />}</Field>
      <Field label="Email" error={tried && wrong.email}>{(props) => <Input {...props} type="email" autoComplete="username" autoCapitalize="none" value={email} onChange={(event) => setEmail(event.target.value)} />}</Field>
      <Field label="Phone" optional>{(props) => <Input {...props} type="tel" autoComplete="tel" placeholder="+234 803 000 0000" value={value.phone} onChange={(event) => set({ phone: event.target.value })} />}</Field>
      <Field label="Password" hint="At least 8 characters." error={tried && wrong.password}>{(props) => <PasswordInput {...props} autoComplete="new-password" value={value.password} onChange={(event) => set({ password: event.target.value })} />}</Field>
      <Field label="Password again" error={(tried || value.again.length >= value.password.length) && !!value.again && wrong.again || (tried && wrong.again)}>{(props) => <PasswordInput {...props} what="second password" autoComplete="new-password" value={value.again} onChange={(event) => set({ again: event.target.value })} />}</Field>
      <Problem error={registerMutation.error} />
      <Button type="submit" className="w-full" disabled={registerMutation.isPending}>{registerMutation.isPending ? "Creating account…" : "Create account"}</Button>
    </form>
  );
}

export default function AuthPage() {
  const [, go] = useLocation(), { user } = useAuth();
  const [joining, setJoining] = useState(false), [email, setEmail] = useState("");
  useEffect(() => { if (user) go("/"); }, [user, go]);
  return (
    <SignedOut title={joining ? "Create an account" : "Sign in"}>
      {joining ? <Join email={email} setEmail={setEmail} /> : <SignIn email={email} setEmail={setEmail} />}
      <p className="mt-4 border-t pt-3 text-center text-sm text-muted-foreground">{joining ? "Already have an account?" : "New to CrestManager?"} <button type="button" className="inline-flex min-h-11 items-center px-1 font-semibold text-primary underline-offset-4 hover:underline" onClick={() => setJoining(!joining)}>{joining ? "Sign in" : "Create an account"}</button></p>
    </SignedOut>
  );
}
