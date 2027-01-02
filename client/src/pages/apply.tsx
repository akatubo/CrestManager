import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { AlertTriangle, Camera, CheckCircle2, FileText, Trash2, Upload } from "lucide-react";
import CowrisLogo from "@/assets/cowris-logo.jpg";
import { Confirm, Facts, Field, LoadError, RowsLoading, SaveError, Section, selectClass, Status } from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { money, rentText, showDate } from "@/lib/format";
import { showFirstProblem } from "@/lib/forms";
import { errorMessage, queryClient } from "@/lib/queryClient";
import { shrinkImage } from "@/lib/shrink-image";
import type { RentFrequency } from "@shared/rent";
import { aboutSchema, consentPoints, FILE_KINDS, guarantorSchema, hasGuarantor, ID_FILES, MAX_FILE_BYTES, needsGuarantor, problems, unfinished, workSchema, type Answers, type ApplicationStatus, type FileKind } from "@shared/application";
import { unitName } from "@shared/places";

type Form = {
  status: ApplicationStatus; name: string; company: string; propertyName: string; address: string; unitNumber: string; startDate: string; endDate: string | null; rentAmount: string; rentFrequency: RentFrequency; depositAmount: string | null;
  expiresAt: string; consentAt: string | null; requestNote: string | null; answers: Answers; files: { id: string; kind: FileKind; contentType: string; size: number }[];
  identity: { service: boolean; state: "none" | "started" | "stopped" | "done" }; canAskAgain: boolean;
};
const STEPS = { start: "Before you start", about: "About you", work: "Your work", identity: "Your ID", guarantor: "Your guarantor", send: "Check and send" } as const;
type Step = keyof typeof STEPS;
const ORDER = Object.keys(STEPS) as Step[];

const KEPT = "crest-application";
/** The link's secret is kept for this tab only, so they can go to the ID check and come back. Neither it nor the ID check's marker stays in the address. */
function arrive() {
  const given = new URLSearchParams(window.location.hash.slice(1)).get("token"), cameBack = new URLSearchParams(window.location.search).has("verificationSessionId");
  if (given) sessionStorage.setItem(KEPT, given);
  if (given || cameBack) window.history.replaceState(window.history.state, "", "/apply");
  return { token: given ?? sessionStorage.getItem(KEPT) ?? "", cameBack };
}
async function call<T = Form>(token: string, method: string, path = "", body?: object | FormData): Promise<T> {
  const response = await fetch(`/api/apply${path}`, { method, headers: { "x-application": token, ...(body && !(body instanceof FormData) ? { "Content-Type": "application/json" } : {}) }, body: body instanceof FormData ? body : body && JSON.stringify(body) });
  if (!response.ok) throw new Error(errorMessage(response.status, await response.text()));
  return response.json();
}

const Frame = ({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) => {
  useEffect(() => { document.title = `${title} · CrestManager`; }, [title]);
  return (
    <main id="content" className="mx-auto min-h-dvh w-full max-w-2xl space-y-5 px-4 py-6 sm:py-10">
      <div className="flex items-center gap-3"><img src={CowrisLogo} alt="" className="h-10 w-10 rounded-lg" /><p className="text-base font-bold leading-tight">CrestManager</p></div>
      <div><h1 className="text-balance text-[22px] font-semibold leading-tight sm:text-[28px]">{title}</h1>{note && <p className="mt-1 break-words text-sm text-muted-foreground">{note}</p>}</div>
      {children}
    </main>
  );
};
const Note = ({ children }: { children: ReactNode }) => <p className="flex items-start gap-2 rounded-lg bg-amber-100 p-3 text-sm text-amber-700"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /><span className="min-w-0 whitespace-pre-line break-words">{children}</span></p>;

/** One kind of document: what has been added, and a button to add it. */
function FilePicker({ token, form, kind, label, hint, selfie, missing, onChange }: { token: string; form: Form; kind: FileKind; label: string; hint?: string; selfie?: boolean; missing?: string | false; onChange: (form: Form) => void }) {
  const input = useRef<HTMLInputElement>(null), [fault, setFault] = useState(""), identity = ID_FILES.includes(kind), files = form.files.filter((file) => file.kind === kind), many = kind === "bank_statement";
  const add = useMutation({
    mutationFn: async (file: File) => {
      const small = await shrinkImage(file);
      if (small.size > MAX_FILE_BYTES) throw new Error("This file is over 4 MB. Choose a smaller one.");
      const body = new FormData(); body.append("kind", kind); body.append("file", small, "file");
      return call(token, "POST", "/files", body);
    },
    onSuccess: (next) => { setFault(""); onChange(next); }, onError: (error) => setFault(/fetch|network|load failed/i.test(error.message) ? "It didn't upload. Check your connection and try again." : error.message),
  });
  const remove = useMutation({ mutationFn: (id: string) => call(token, "DELETE", `/files/${id}`), onSuccess: onChange, onError: () => setFault("It wasn't removed. Check your connection and try again.") });
  const Icon = identity ? Camera : Upload, shown = fault || (!files.length && missing) || "";
  return (
    <div className="rounded-lg border p-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-40"><p className="text-sm font-medium">{label}</p>{hint && <p className="text-sm text-muted-foreground">{hint}</p>}</div>
        {(many || !files.length || identity) && <Button type="button" variant="outline" disabled={add.isPending} aria-invalid={shown ? true : undefined} aria-label={`${files.length && !many ? "Change" : "Add"}: ${label}`} onClick={() => input.current?.click()}><Icon aria-hidden />{add.isPending ? "Uploading…" : files.length ? (many ? "Add another" : "Change") : identity ? "Add photo" : "Add file"}</Button>}
        <input ref={input} type="file" className="hidden" tabIndex={-1} aria-hidden accept={identity ? "image/*" : "image/*,application/pdf"} {...(selfie ? { capture: "user" as const } : {})} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) add.mutate(file); }} />
      </div>
      {files.length > 0 && <ul className="mt-2 divide-y border-t">{files.map((file, index) => <li key={file.id} className="flex min-h-11 items-center gap-2 pt-1 text-sm"><CheckCircle2 className="h-4 w-4 shrink-0 text-green-700" aria-hidden /><span className="min-w-0 flex-1">{FILE_KINDS[kind]} {files.length > 1 ? index + 1 : ""} added <span className="tabular-nums text-muted-foreground">({Math.max(1, Math.round(file.size / 1024))} KB)</span></span>
        <Button type="button" size="icon" variant="ghost" aria-label={`Remove ${FILE_KINDS[kind].toLowerCase()}${files.length > 1 ? ` ${index + 1}` : ""}`} disabled={remove.isPending} onClick={() => remove.mutate(file.id)}><Trash2 aria-hidden /></Button></li>)}</ul>}
      {shown && <p role="alert" className="mt-2 flex items-start gap-1.5 text-sm text-destructive"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{shown}</p>}
    </div>
  );
}

function Steps({ token, form, cameBack, onForm, onGone }: { token: string; form: Form; cameBack: boolean; onForm: (form: Form) => void; onGone: () => void }) {
  const left = (now: Form, answers: Answers) => unfinished(answers, now.files.map((file) => file.kind), now.rentFrequency, now.identity.state === "done");
  const [step, setStep] = useState<Step>(() => !form.consentAt ? "start" : cameBack ? "identity" : form.status === "changes" ? "send" : left(form, form.answers)[0] ?? "send");
  const [answers, setAnswers] = useState<Answers>(form.answers), [agree, setAgree] = useState(false), [tried, setTried] = useState(false);
  const top = useRef<HTMLDivElement>(null), saved = useRef(JSON.stringify(form.answers)), queue = useRef<Promise<unknown>>(Promise.resolve());
  const number = ORDER.indexOf(step) + 1, missing = left(form, answers), needed = needsGuarantor(form.rentFrequency), { service, state } = form.identity;

  // One at a time, so an older save can never land after a newer one.
  const store = (now: Answers) => {
    const text = JSON.stringify(now);
    const next = queue.current.catch(() => {}).then(async () => { if (text === saved.current) return; const result = await call(token, "PUT", "", now); saved.current = text; onForm(result); });
    queue.current = next;
    return next;
  };
  const go = (to: Step) => { setTried(false); save.reset(); setStep(to); window.scrollTo(0, 0); setTimeout(() => top.current?.focus({ preventScroll: true })); };
  const save = useMutation({ mutationFn: async (to: Step) => { await store(answers); return to; }, onSuccess: go });
  const consent = useMutation({ mutationFn: () => call(token, "POST", "/consent", { agree }), onSuccess: (next) => { onForm(next); go(left(next, answers)[0] ?? "send"); } });
  const identify = useMutation({ mutationFn: () => call<{ url: string }>(token, "POST", "/identity"), onSuccess: ({ url }) => window.location.assign(url) });
  const send = useMutation({ mutationFn: async () => { await store(answers); return call(token, "POST", "/submit"); }, onSuccess: (next) => { onForm(next); window.scrollTo(0, 0); } });

  const about = answers.about ?? {}, work = answers.work ?? {}, guarantor = (answers.guarantor ?? {}) as Record<string, any>;
  const wrongAbout = problems(aboutSchema, about), wrongWork = problems(workSchema, work), wrongGuarantor = needed || hasGuarantor(answers) ? problems(guarantorSchema, guarantor) : {};
  const has = (kind: FileKind) => form.files.some((file) => file.kind === kind);
  const proof = tried && !has("bank_statement") && (work.kind === "other" ? "Add a bank statement." : work.kind === "self_employed" && !has("registration") && "Add your business registration or your bank statements.");
  const sentence = (error?: string) => tried && error ? `${error}${/[.?!]$/.test(error) ? "" : "."}` : false;
  const line = (part: "about" | "work" | "guarantor", key: string, label: string, wrong: Record<string, string>, props: Omit<React.ComponentProps<typeof Input>, "value" | "onChange"> & { hint?: string; optional?: boolean; long?: boolean } = {}) => {
    const { hint, optional, long, ...rest } = props, value = ((answers[part] as Record<string, string> | undefined)?.[key]) ?? "", change = (text: string) => setAnswers({ ...answers, [part]: { ...answers[part], [key]: text } });
    return <Field key={key} label={label} hint={hint} optional={optional} error={sentence(wrong[key])}>{(field) => long ? <Textarea {...field} rows={3} maxLength={500} value={value} onChange={(event) => change(event.target.value)} autoComplete={rest.autoComplete} /> : <Input {...field} maxLength={200} {...rest} value={value} onChange={(event) => change(event.target.value)} />}</Field>;
  };
  const next = ORDER[number] as Step;
  /** Goes on when the step is complete. Saves either way, so nothing typed is lost. */
  const onwards = (ready: boolean) => (event: React.FormEvent<HTMLFormElement>) => { event.preventDefault(); setTried(true); if (ready) save.mutate(next); else { showFirstProblem(event); store(answers).catch(() => {}); } };
  const quietly = () => { store(answers).catch(() => {}); };
  const buttons = (label = "Save and continue") => <>
    <SaveError error={save.error} />
    <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between"><Button type="button" variant="outline" disabled={save.isPending} onClick={() => save.mutate(ORDER[number - 2])}>Back</Button><Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : label}</Button></div></>;

  const offer = <Section title="Your offer"><Facts className="-my-2.5" items={[["Home", `${unitName(form.unitNumber, true)}, ${form.propertyName}`], ["Address", form.address], ["Rent", rentText(form.rentAmount, form.rentFrequency)], ["Lease", form.endDate ? `${showDate(form.startDate)} to ${showDate(form.endDate)}` : `From ${showDate(form.startDate)}`], !!form.depositAmount && Number(form.depositAmount) > 0 && ["Refundable deposit", money(form.depositAmount)]]} /></Section>;
  const content: Record<Step, () => ReactNode> = {
    start: () => <form className="space-y-5" onSubmit={(event) => { event.preventDefault(); setTried(true); if (agree) consent.mutate(); else showFirstProblem(event); }}>
      {offer}
      <Section title="What you'll need"><ul className="list-disc space-y-1 pl-5 text-sm"><li>Your passport, driver's licence, voter's card or national ID, and a phone with a camera</li><li>Your employer's details, or your business registration or six months of bank statements</li><li>{needed ? "Someone who agrees to be your guarantor" : "A guarantor's details, if you have one"}</li></ul><p className="mt-3 text-sm text-muted-foreground">It takes about 10 minutes. You can stop and come back with the same link until {showDate(form.expiresAt)}.</p></Section>
      <Section title="How your details are used"><ul className="list-disc space-y-2 pl-5 text-sm">{consentPoints(form.company, service).map((point) => <li key={point}>{point}</li>)}</ul>
        <label className="mt-4 flex min-h-11 cursor-pointer items-start gap-3 border-t pt-4 text-sm font-medium"><input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-primary" aria-invalid={tried && !agree ? true : undefined} aria-describedby={tried && !agree ? "agree-error" : undefined} checked={agree} onChange={(event) => setAgree(event.target.checked)} />I've read this, and I agree to my details being used this way.</label>
        {tried && !agree && <p id="agree-error" role="alert" className="mt-1 text-sm text-destructive">Tick the box to go on.</p>}</Section>
      <SaveError error={consent.error} /><Button type="submit" className="w-full sm:w-auto" disabled={consent.isPending}>{consent.isPending ? "Saving…" : "Agree and start"}</Button>
    </form>,
    about: () => <form noValidate className="space-y-5" onBlur={quietly} onSubmit={onwards(!Object.keys(wrongAbout).length)}><Section><div className="space-y-5">
      {line("about", "fullName", "Full name", wrongAbout, { hint: "As it is written on your ID.", autoComplete: "name" })}
      {line("about", "dateOfBirth", "Date of birth", wrongAbout, { type: "date", autoComplete: "bday" })}
      {line("about", "phone", "Phone", wrongAbout, { type: "tel", autoComplete: "tel", placeholder: "0803 000 0000" })}
      {line("about", "address", "Where you live now", wrongAbout, { long: true, autoComplete: "street-address" })}</div></Section>{buttons()}</form>,
    work: () => <form noValidate className="space-y-5" onBlur={quietly} onSubmit={onwards(!missing.includes("work"))}><Section><div className="space-y-5">
      <Field label="How do you earn a living?" error={sentence(wrongWork.kind)}>{(props) => <select {...props} className={selectClass} value={work.kind ?? ""} onChange={(event) => setAnswers({ ...answers, work: { ...work, kind: event.target.value } })}><option value="">Choose…</option><option value="employed">I have a job</option><option value="self_employed">I work for myself or own a business</option><option value="other">Another way, such as a pension or family support</option></select>}</Field>
      {work.kind === "employed" && <>{line("work", "employer", "Employer", wrongWork, { autoComplete: "organization" })}{line("work", "jobTitle", "Your job", wrongWork, { autoComplete: "organization-title" })}{line("work", "address", "Office address", wrongWork, { long: true })}
        {line("work", "contactName", "Who can confirm you work there?", wrongWork, { hint: "Someone in HR, or your manager." })}<div className="grid gap-5 sm:grid-cols-2">{line("work", "contactPhone", "Their phone", wrongWork, { type: "tel" })}{line("work", "contactEmail", "Their email", wrongWork, { type: "email", optional: true, autoCapitalize: "none" })}</div>
        <p className="text-sm text-muted-foreground">{form.company} will contact your employer using details they look up themselves.</p></>}
      {work.kind === "self_employed" && <>{line("work", "business", "Business name", wrongWork, { autoComplete: "organization" })}{line("work", "activity", "What the business does", wrongWork, { long: true })}{line("work", "address", "Where you work from", wrongWork, { long: true })}</>}
      {work.kind === "other" && line("work", "explanation", "How will you pay the rent?", wrongWork, { long: true })}</div></Section>
      {!!work.kind && <Section title="Documents" note={work.kind === "employed" ? "Optional, but these can speed things up." : work.kind === "self_employed" ? "Add your registration, or six months of bank statements." : "Add six months of bank statements."}><div className="space-y-3">
        {work.kind === "employed" && <FilePicker {...{ token, form }} kind="employment" label="Employment letter or staff ID" hint="Photo or PDF" onChange={onForm} />}
        {work.kind === "self_employed" && <FilePicker {...{ token, form }} kind="registration" label="Business registration" hint="Photo or PDF" missing={proof} onChange={onForm} />}
        {work.kind !== "employed" && <FilePicker {...{ token, form }} kind="bank_statement" label="Bank statements" hint="Photos or PDFs, without your PIN or card details" missing={work.kind === "other" && proof} onChange={onForm} />}</div></Section>}{buttons()}</form>,
    identity: () => <form noValidate className="space-y-5" onSubmit={onwards(!missing.includes("identity"))}>
      {service ? <Section title="ID check by Didit" action={state === "done" ? <Status tone="good">Done</Status> : state === "none" ? undefined : <Status tone="due">{state === "stopped" ? "Not finished" : "In progress"}</Status>}><div className="space-y-4 text-sm">
        {state === "done" ? <p>Your ID check is finished. {form.company} will see the result.</p> : <>
          <p>You'll go to Didit's secure page to take a photo of your ID and a short video of your face. Then you'll come back here.</p>
          {state === "started" && <p className="text-muted-foreground">If you've just finished, the result can take a minute to arrive.</p>}
          {state === "stopped" && <p>Your last check wasn't finished, so you'll need to start again.</p>}
          {tried && <p role="alert" className="text-destructive">Finish the ID check before you go on.</p>}
          <SaveError error={identify.error} />
          <Button type="button" variant="outline" disabled={identify.isPending} onClick={() => identify.mutate()}><Camera aria-hidden />{identify.isPending ? "Opening…" : state === "started" ? "Carry on with the ID check" : state === "stopped" ? "Start again" : "Start the ID check"}</Button></>}</div></Section>
        : <Section title="Photos of your ID" note="Use your passport, driver's licence, voter's card or national ID."><div className="space-y-3">
          <FilePicker {...{ token, form }} kind="id_front" label="Front of your ID" hint="Lay it flat, with every corner showing." missing={tried && "Add a photo of your ID."} onChange={onForm} />
          <FilePicker {...{ token, form }} kind="id_back" label="Back of your ID (optional)" hint="Not needed for a passport." onChange={onForm} />
          <FilePicker {...{ token, form }} kind="selfie" selfie label="A photo of you" hint="Face the camera in good light, without a hat or sunglasses." missing={tried && "Add a photo of yourself."} onChange={onForm} /></div></Section>}
      {buttons("Continue")}
      {service && state !== "done" && <Button type="button" variant="ghost" className="w-full" disabled={save.isPending} onClick={() => save.mutate("guarantor")}>Do this later</Button>}</form>,
    guarantor: () => <form noValidate className="space-y-5" onBlur={quietly} onSubmit={onwards(!Object.keys(wrongGuarantor).length)}><Section title={needed ? undefined : "Optional"}><div className="space-y-5">
      <p className="text-sm">A guarantor agrees to answer for the rent if you can't pay it.{needed ? "" : " You don't have to name one for monthly rent. Leave this blank to skip it."} {form.company} will call them.</p>
      {line("guarantor", "name", "Full name", wrongGuarantor)}{line("guarantor", "relationship", "How you know them", wrongGuarantor, { placeholder: "Such as brother or employer" })}
      <div className="grid gap-5 sm:grid-cols-2">{line("guarantor", "phone", "Phone", wrongGuarantor, { type: "tel" })}{line("guarantor", "email", "Email", wrongGuarantor, { type: "email", optional: true, autoCapitalize: "none" })}</div>{line("guarantor", "address", "Address", wrongGuarantor, { long: true })}
      <div><label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm"><input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-primary" aria-invalid={sentence(wrongGuarantor.agreed) ? true : undefined} checked={guarantor.agreed === true} onChange={(event) => setAnswers({ ...answers, guarantor: { ...guarantor, agreed: event.target.checked } })} />They know I'm naming them, and agree to be called.</label>
        {sentence(wrongGuarantor.agreed) && <p role="alert" className="text-sm text-destructive">{sentence(wrongGuarantor.agreed)}</p>}</div></div></Section>{buttons()}</form>,
    send: () => <div className="space-y-5">
      <Section title="Your application" flush><ul className="divide-y">{(["about", "work", "identity", "guarantor"] as const).map((part) => { const skipped = part === "guarantor" && !needed && !hasGuarantor(answers), done = !missing.includes(part); return (
        <li key={part} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3"><span className="min-w-0 flex-1 basis-32 font-medium">{STEPS[part]}</span><Status tone={skipped ? "quiet" : done ? "good" : "due"}>{skipped ? "Skipped" : done ? "Complete" : "Not finished"}</Status><Button type="button" size="sm" variant="outline" aria-label={`${done ? "Change" : "Finish"} ${STEPS[part].toLowerCase()}`} onClick={() => go(part)}>{done ? "Change" : "Finish"}</Button></li>); })}</ul></Section>
      {offer}
      <p className="text-sm">Once you send this, you can't change it unless {form.company} asks you to.</p>
      <SaveError error={send.error} />
      <Button className="w-full sm:w-auto" disabled={missing.length > 0 || send.isPending} aria-describedby={missing.length ? "send-hint" : undefined} onClick={() => send.mutate()}>{send.isPending ? "Sending…" : "Send application"}</Button>
      {missing.length > 0 && <p id="send-hint" className="text-sm text-muted-foreground">Finish {missing.map((part) => STEPS[part].toLowerCase()).join(", ")} to send it.</p>}
    </div>,
  };
  return (
    <Frame title={STEPS[step]} note={`Your application to ${form.company} for ${unitName(form.unitNumber)}, ${form.propertyName}`}>
      <div ref={top} tabIndex={-1} className="!outline-none"><p className="text-sm font-medium">Step {number} of {ORDER.length}<span className="sr-only">: {STEPS[step]}</span></p><div aria-hidden className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-primary" style={{ width: `${(number / ORDER.length) * 100}%` }} /></div></div>
      {form.requestNote && <Note><strong>{form.company} asked for a change: </strong>{form.requestNote}</Note>}
      {content[step]()}
      <div className="border-t pt-3"><Withdraw token={token} home={`${unitName(form.unitNumber)}, ${form.propertyName}`} onGone={onGone} /></div>
    </Frame>
  );
}

function AskAgain({ token, company, onForm }: { token: string; company: string; onForm: (form: Form) => void }) {
  const [message, setMessage] = useState(""), [tried, setTried] = useState(false);
  const ask = useMutation({ mutationFn: () => call(token, "POST", "/review", { message: message.trim() }), onSuccess: onForm });
  return <Section title="Think something was missed?"><form noValidate className="space-y-4" onSubmit={(event) => { event.preventDefault(); setTried(true); if (message.trim().length < 5) showFirstProblem(event); else ask.mutate(); }}>
    <Field label={`Ask ${company} to look again`} hint="You can ask once." error={tried && message.trim().length < 5 && "Say what they should look at again."}>{(props) => <Textarea {...props} rows={4} maxLength={1000} value={message} onChange={(event) => setMessage(event.target.value)} />}</Field>
    <SaveError error={ask.error} /><Button type="submit" variant="outline" disabled={ask.isPending}>{ask.isPending ? "Sending…" : "Ask them to look again"}</Button></form></Section>;
}

/** The form for someone invited to rent a unit. They have a private link, not an account. */
export default function Apply() {
  const [{ token, cameBack }] = useState(arrive), [gone, setGone] = useState(false), key = ["application-form"];
  const query = useQuery<Form>({ queryKey: key, queryFn: () => call(token, "GET"), enabled: !!token && !gone,
    // Back from the ID check: its result can arrive a few seconds later.
    refetchInterval: ({ state }) => cameBack && state.data?.identity.state === "started" && state.dataUpdateCount < 12 ? 5000 : false });
  const form = query.data, set = (next: Form) => queryClient.setQueryData(key, next);
  if (gone) return <Frame title="Application withdrawn"><Section><p role="status" className="text-sm">Your details and documents have been deleted. You can close this page.</p></Section></Frame>;
  if (!token) return <Frame title="Open your link again"><Section><p className="text-sm">Open the link in the email you were sent. What you saved is still there. If you can't find the email, ask your property manager to send it again.</p></Section></Frame>;
  if (!form) return query.isError ? <Frame title={/link/i.test(query.error.message) ? "This link doesn't work" : "Your application"}><Section flush>{/link/i.test(query.error.message) ? <p role="alert" className="p-4 text-sm">{query.error.message}</p> : <LoadError queries={[query]} what="your application" />}</Section></Frame> : <Frame title="Your application"><Section flush><RowsLoading rows={4} /></Section></Frame>;

  const home = `${unitName(form.unitNumber)}, ${form.propertyName}`;
  if (form.status === "invited" || form.status === "changes") return <Steps key={form.status} token={token} form={form} cameBack={cameBack && form.status === "invited"} onForm={set} onGone={() => setGone(true)} />;
  const [title, text] = {
    submitted: ["Application sent", `${form.company} is checking your details for ${home}. They'll email you when they've decided, or if they need anything else. They may call your employer and guarantor.`],
    approved: ["You've been approved", `${form.company} has approved you for ${home}. We've emailed you how to sign in.`],
    rejected: ["Your application wasn't successful", `${form.company} has decided not to go ahead with your application for ${home}. Your details and documents will be deleted within 90 days.`],
    cancelled: ["Application closed", `${form.company} has closed this application. Your details and documents will be deleted within 90 days.`],
    expired: ["This link has expired", `Ask ${form.company} to send your link again. What you saved is still there.`],
  }[form.status];
  return (
    <Frame title={title}>
      <Section><div role="status" className="flex items-start gap-3 text-sm">{form.status === "submitted" || form.status === "approved" ? <CheckCircle2 className="h-5 w-5 shrink-0 text-green-700" aria-hidden /> : <FileText className="h-5 w-5 shrink-0 text-slate-500" aria-hidden />}<p>{text}</p></div>
        {form.status === "approved" && <Button asChild className="mt-4"><Link href="/auth">Sign in</Link></Button>}</Section>
      {form.canAskAgain && <AskAgain token={token} company={form.company} onForm={set} />}
      {form.status === "submitted" && <Withdraw token={token} home={home} onGone={() => setGone(true)} />}
    </Frame>
  );
}

function Withdraw({ token, home, onGone }: { token: string; home: string; onGone: () => void }) {
  const [asking, setAsking] = useState(false), withdraw = useMutation({ mutationFn: () => call<object>(token, "POST", "/withdraw"), onSuccess: () => { sessionStorage.removeItem(KEPT); onGone(); } });
  return <><Button type="button" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setAsking(true)}>Withdraw my application</Button>
    <Confirm question={asking ? { title: "Withdraw your application?", body: "Everything you've sent is deleted straight away. This can't be undone.", facts: [["Home", home]], confirm: "Withdraw and delete", danger: true } : null} pending={withdraw.isPending} error={withdraw.error} onClose={() => { setAsking(false); withdraw.reset(); }} run={() => withdraw.mutate()} /></>;
}
