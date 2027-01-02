import { useState, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useParams } from "wouter";
import { AlertTriangle, FileText, SearchX } from "lucide-react";
import { LinkToSend } from "@/components/app/link-to-send";
import { NewAccount } from "@/components/app/new-account";
import { Photos } from "@/components/app/photos";
import { Confirm, Empty, Facts, Field, Loaded, Page, Panel, SaveError, Section, selectClass, Status, type Question, type Tone } from "@/components/app/ui";
import { Header } from "@/components/layout/header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useAccess } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { money, phoneHref, rentText, showDate, showPhone, showTime, words } from "@/lib/format";
import { showFirstProblem } from "@/lib/forms";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { applicantState, type ApplicantDetail } from "@/lib/records";
import { lagosDate } from "@shared/rent";
import { CHECKS, FILE_KINDS, ID_FILES, sameName, SOURCES, type CheckKind, type FileKind } from "@shared/application";
import { unitName } from "@shared/places";

type Answer = { emailed?: boolean; link?: string | null; temporaryPassword?: string; name?: string; email?: string; tenantId?: string };
const RESULTS: Record<string, { label: string; tone: Tone }> = { passed: { label: "Passed", tone: "good" }, failed: { label: "Not passed", tone: "bad" }, review: { label: "Needs a closer look", tone: "due" } };
const phone = (value?: string) => value && <a className="font-medium text-primary underline-offset-4 hover:underline" href={phoneHref(value)}>{showPhone(value)}</a>;
const Warning = ({ children }: { children: ReactNode }) => <p className="flex items-start gap-2 rounded-lg bg-amber-100 p-3 text-sm text-amber-700"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /><span>{children}</span></p>;

const nameOf = (kind: FileKind) => kind === "selfie" ? "Photo of them" : FILE_KINDS[kind];

/** What they told us for one check, and the documents that go with it. */
function Told({ row, kind }: { row: ApplicantDetail; kind: CheckKind }) {
  const { about = {}, work = {}, guarantor = {} } = row.answers as { about?: Record<string, string>; work?: Record<string, string>; guarantor?: Record<string, string> };
  const files = row.files.filter((file) => ID_FILES.includes(file.kind) === (kind === "identity")), url = (id: string) => `/api/applications/${row.id}/files/${id}`;
  const pictures = files.filter((file) => file.contentType !== "application/pdf"), papers = files.filter((file) => file.contentType === "application/pdf");
  const facts = {
    identity: [["Full name", about.fullName], ["Date of birth", about.dateOfBirth && showDate(about.dateOfBirth)], ["Lives at", about.address]],
    work: work.kind === "employed" ? [["Works for", work.employer], ["Job", work.jobTitle], ["Office", work.address], ["Person to confirm", work.contactName], ["Their phone", phone(work.contactPhone)], ["Their email", work.contactEmail]]
      : work.kind === "self_employed" ? [["Own business", work.business], ["What it does", work.activity], ["Works from", work.address]] : [["How they'll pay", work.explanation]],
    guarantor: [["Name", guarantor.name], ["How they know them", guarantor.relationship], ["Phone", phone(guarantor.phone)], ["Email", guarantor.email], ["Address", guarantor.address]],
  }[kind].filter((item) => item[1]) as [string, ReactNode][];
  return <>
    {facts.length ? <Facts className="-my-2.5" items={facts} /> : <p className="text-sm text-muted-foreground">Nothing filled in yet.</p>}
    {kind !== "guarantor" && pictures.length > 0 && <div className="grid gap-4 sm:grid-cols-3">{pictures.map((file) => <div key={file.id}><p className="mb-1 text-sm text-muted-foreground">{nameOf(file.kind)}</p><Photos urls={[url(file.id)]} of={nameOf(file.kind)} single /></div>)}</div>}
    {kind !== "guarantor" && papers.length > 0 && <ul className="flex flex-wrap gap-2">{papers.map((file) => <li key={file.id}><Button asChild size="sm" variant="outline"><a href={url(file.id)} download><FileText aria-hidden />{FILE_KINDS[file.kind]} (PDF)</a></Button></li>)}</ul>}
  </>;
}

/** What was found when it was checked. */
function Found({ row, kind }: { row: ApplicantDetail; kind: CheckKind }) {
  const found = row.found.find((item) => item.kind === kind);
  if (!found) return null;
  const { details } = found, told = row.answers.about ?? {};
  const mismatch = kind === "identity" && details.name && told.fullName && !sameName(details.name, told.fullName), otherDate = kind === "identity" && details.dateOfBirth && told.dateOfBirth && details.dateOfBirth !== told.dateOfBirth;
  return (
    <div className="space-y-3 rounded-lg bg-slate-100 p-3 text-sm">
      <p className="font-semibold">{found.by ? `Checked by ${found.by}` : "Checked by Didit"}, {showTime(found.at)}</p>
      {mismatch && <Warning>The name on the ID is {details.name}, but they told us {told.fullName}.</Warning>}
      {otherDate && <Warning>The ID says they were born on {showDate(details.dateOfBirth)}, but they told us {showDate(told.dateOfBirth!)}.</Warning>}
      <Facts className="-my-2.5" items={[
        !!details.name && ["Name on ID", details.name], !!details.document && ["Document", details.country ? `${details.document}, ${details.country}` : details.document], !!details.expires && ["Runs out", showDate(details.expires)],
        typeof details.faceMatch === "number" && ["Face match", `${details.faceMatch}%`], !!details.warnings?.length && ["Didit noted", details.warnings.map((item: string) => words(item.toLowerCase())).join(", ")],
        !!details.spokeTo && ["Spoke to", details.spokeTo], !!details.contact && ["Using", details.contact], !!details.source && ["Contact found", SOURCES[details.source as keyof typeof SOURCES]], !!details.date && ["On", showDate(details.date)],
      ]} />
      {found.note && <p className="break-words"><span className="text-muted-foreground">Note: </span>{found.note}</p>}
    </div>
  );
}

function RecordCheck({ row, kind, onClose }: { row: ApplicantDetail; kind: CheckKind | null; onClose: () => void }) {
  const empty = { passed: "", spokeTo: "", contact: "", source: "", date: lagosDate(), note: "" };
  const [value, setValue] = useState(empty), [tried, setTried] = useState(false), { toast } = useToast();
  const set = (part: Partial<typeof value>) => setValue({ ...value, ...part }), close = () => { onClose(); setValue(empty); setTried(false); save.reset(); };
  const save = useMutation({
    mutationFn: () => apiRequest("POST", `/api/applications/${row.id}/checks`, { kind, passed: value.passed === "yes", note: value.note.trim() || undefined, contact: kind !== "identity" && value.spokeTo.trim() ? { spokeTo: value.spokeTo, contact: value.contact, source: value.source, date: value.date } : undefined }),
    onSuccess: () => { queryClient.invalidateQueries(); toast({ title: "Check saved" }); close(); },
  });
  const calls = kind === "guarantor" || (kind === "work" && row.answers.work?.kind === "employed"), called = calls || !!value.spokeTo.trim();
  const wrong = {
    passed: !value.passed && "Choose one.", spokeTo: calls && !value.spokeTo.trim() && "Say who you spoke to.", contact: kind !== "identity" && called && !value.contact.trim() && "Enter the number or email you used.",
    source: kind !== "identity" && called && !value.source && "Choose where you found it.", date: kind !== "identity" && called && (!value.date || value.date > lagosDate()) && "Choose the day you spoke, today or earlier.",
    note: !value.note.trim() && (value.passed === "no" ? "Say what was wrong." : kind === "work" && !called && "Say what you looked at."),
  };
  return (
    <Panel open={!!kind} onClose={close} title={kind ? `Check ${kind === "identity" ? "identity" : kind === "work" ? "work or income" : "guarantor"}` : ""} description={row.name}
      footer={<Button type="submit" form="record-check" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save check"}</Button>}>
      <form id="record-check" noValidate className="space-y-5" onSubmit={(event) => { event.preventDefault(); setTried(true); if (Object.values(wrong).some(Boolean)) showFirstProblem(event); else save.mutate(); }}>
        {kind === "identity" ? <p className="text-sm">Compare the photo on their ID with the photo of them. Check that the name and date of birth match, and that the ID hasn't run out.</p>
          : calls ? <p className="rounded-lg bg-brand-100 p-3 text-sm text-brand-800">{kind === "work" ? "Don't rely on the number they gave you. Look up the employer's own number or email, and ask for the person who can confirm it." : "Call the guarantor yourself. Check that they know the applicant and understand they may have to pay the rent."}</p>
          : <p className="text-sm">Check that the documents match what they told you. If you call someone, record it here too.</p>}
        {kind !== "identity" && <>
          <Field label="Who you spoke to" optional={!calls} error={tried && wrong.spokeTo}>{(props) => <Input {...props} maxLength={200} value={value.spokeTo} onChange={(event) => set({ spokeTo: event.target.value })} />}</Field>
          {called && <>
            <Field label="Number or email you used" error={tried && wrong.contact}>{(props) => <Input {...props} maxLength={200} value={value.contact} onChange={(event) => set({ contact: event.target.value })} />}</Field>
            <Field label="Where you found it" error={tried && wrong.source}>{(props) => <select {...props} className={selectClass} value={value.source} onChange={(event) => set({ source: event.target.value })}><option value="">Choose…</option>{Object.entries(SOURCES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>}</Field>
            <Field label="Date" error={tried && wrong.date}>{(props) => <Input {...props} type="date" max={lagosDate()} value={value.date} onChange={(event) => set({ date: event.target.value })} />}</Field>
          </>}
        </>}
        <Field label="Result" error={tried && wrong.passed}>{(props) => <select {...props} className={selectClass} value={value.passed} onChange={(event) => set({ passed: event.target.value })}><option value="">Choose…</option><option value="yes">It matches what they told us</option><option value="no">Something is wrong</option></select>}</Field>
        <Field label="Note" optional={value.passed !== "no" && (called || kind === "identity")} hint="Only your company sees this." error={tried && wrong.note}>{(props) => <Textarea {...props} maxLength={1000} value={value.note} onChange={(event) => set({ note: event.target.value })} />}</Field>
        <SaveError error={save.error} />
      </form>
    </Panel>
  );
}

function AskForMore({ row, open, onClose, onDone }: { row: ApplicantDetail; open: boolean; onClose: () => void; onDone: (result: Answer) => void }) {
  const [parts, setParts] = useState<CheckKind[]>([]), [note, setNote] = useState(""), [tried, setTried] = useState(false);
  const save = useMutation({
    mutationFn: async () => (await apiRequest("POST", `/api/applications/${row.id}/more`, { parts, note: note.trim() })).json() as Promise<Answer>,
    onSuccess: (result) => { queryClient.invalidateQueries(); setParts([]); setNote(""); setTried(false); onClose(); onDone(result); },
  });
  return (
    <Panel open={open} onClose={onClose} title="Ask for more" description={`${row.name} gets an email and a fresh week to reply.`} footer={<Button type="submit" form="ask-more" disabled={save.isPending}>{save.isPending ? "Sending…" : "Send"}</Button>}>
      <form id="ask-more" noValidate className="space-y-5" onSubmit={(event) => { event.preventDefault(); setTried(true); if (note.trim().length < 5) showFirstProblem(event); else save.mutate(); }}>
        <fieldset className="space-y-1"><legend className="mb-1 text-sm font-medium">Which parts need doing again? <span className="font-normal text-muted-foreground">(optional)</span></legend>
          {row.checks.map(({ kind }) => <label key={kind} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm"><input type="checkbox" className="h-5 w-5 shrink-0 accent-primary" checked={parts.includes(kind)} onChange={(event) => setParts(event.target.checked ? [...parts, kind] : parts.filter((other) => other !== kind))} />{CHECKS[kind]}</label>)}
          <p className="text-sm text-muted-foreground">Any check you tick is cleared, and you check it again when they reply.</p></fieldset>
        <Field label="What they need to change" hint="They'll read this, so be clear and polite." error={tried && note.trim().length < 5 && "Say what they need to change."}>{(props) => <Textarea {...props} rows={5} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} />}</Field>
        <p className="text-sm text-muted-foreground">{row.correctionsLeft === 1 ? "This is the last time you can ask." : `You can ask ${row.correctionsLeft} times in all.`}</p>
        <SaveError error={save.error} />
      </form>
    </Panel>
  );
}

type Act = "approve" | "reject" | "reopen" | "cancel" | "link";
export default function ApplicantPage() {
  const { id } = useParams<{ id: string }>(), { team } = useAccess(), { toast } = useToast();
  const query = useQuery<ApplicantDetail>({ queryKey: ["/api/applications", id] }), row = query.data;
  const [checking, setChecking] = useState<CheckKind | null>(null), [asking, setAsking] = useState(false), [question, setQuestion] = useState<(Question & { act: Act }) | null>(null), [approved, setApproved] = useState<Answer | null>(null), [toSend, setToSend] = useState<string | null | undefined>();
  const sentOr = (said: string) => (result: Answer) => { if (result.emailed === false && "link" in result) setToSend(result.link ?? null); else { setToSend(undefined); toast({ title: said }); } };
  const act = useMutation({
    mutationFn: async ({ act, reason }: { act: Act; reason?: string }) => (await apiRequest("POST", `/api/applications/${id}/${act}`, act === "approve" ? { overrideReason: reason } : act === "reject" ? { reason } : {})).json() as Promise<Answer>,
    onSuccess: (result, { act }) => {
      queryClient.invalidateQueries(); setQuestion(null);
      if (act === "approve") { setApproved(result); window.scrollTo(0, 0); }
      else if (act === "link") sentOr("Link sent again")(result);
      else toast({ title: { reject: result.emailed ? "Turned down, and they've been told" : "Turned down. The email didn't go, so tell them yourself.", reopen: "Application opened again", cancel: "Application cancelled" }[act] });
    },
  });
  const missing = /404|not found/i.test(query.error instanceof Error ? query.error.message : "");
  const ask = (next: Question & { act: Act }) => { act.reset(); setQuestion(next); };

  const body = () => {
    if (!row) return null;
    const state = applicantState(row), waiting = row.status === "invited" || row.status === "changes", deciding = row.status === "submitted" && !team;
    const notPassed = row.checks.filter((check) => check.result !== "passed"), unchecked = row.checks.filter((check) => !check.result);
    const facts: Question["facts"] = [["Applicant", row.answers.about?.fullName || row.name], ["Unit", `${row.propertyName}, ${unitName(row.unitNumber)}`], ["Rent", rentText(row.rentAmount, row.rentFrequency)], ["Lease", `${showDate(row.startDate)}${row.endDate ? ` to ${showDate(row.endDate)}` : ", no end date"}`], !!row.depositAmount && Number(row.depositAmount) > 0 && ["Deposit", money(row.depositAmount)]];
    const next = {
      invited: row.started ? `They've started filling it in. Their link works until ${showDate(row.linkExpiresAt)}.` : `They haven't opened it yet. Their link works until ${showDate(row.linkExpiresAt)}.`,
      changes: `You asked them for more. Their link works until ${showDate(row.linkExpiresAt)}.`,
      submitted: unchecked.length ? `Still to check: ${unchecked.map(({ kind }) => CHECKS[kind].toLowerCase()).join(", ")}.` : team ? "Every check is done. Your company's main account makes the decision." : "Every check is done. It's your decision.",
      approved: `Approved by ${row.decidedBy ?? "your company"} on ${showDate(row.decidedAt ?? row.createdAt)}.`, rejected: `Turned down by ${row.decidedBy ?? "your company"} on ${showDate(row.decidedAt ?? row.createdAt)}.`,
      cancelled: "This application was cancelled.", expired: "They ran out of time, so the unit is free again. Sending the link again holds it for them, if it's still empty. What they saved is kept.",
    }[row.status];
    return <>
      {approved && <NewAccount title={`${approved.name} is now a tenant`} name={approved.name!} email={approved.email!} emailed={!!approved.emailed} password={approved.temporaryPassword} actions={<Button asChild><Link href={`/tenants/${approved.tenantId}`}>View tenant</Link></Button>}><p className="text-sm text-muted-foreground">Their account, lease and rent dates are set up. The landlord has been told they were approved, and nothing about the checks.</p></NewAccount>}
      {toSend !== undefined && <section role="status" className="rounded-xl border bg-card p-5"><LinkToSend name={row.name} link={toSend} /></section>}
      <div className="grid items-start gap-6 lg:grid-cols-[3fr_2fr]">
        <div className="min-w-0 space-y-6 max-lg:order-2">
          {(row.consentAt ? row.checks : []).map(({ kind, result }) => <Section key={kind} title={CHECKS[kind]} action={result ? <Status tone={RESULTS[result].tone}>{RESULTS[result].label}</Status> : <Status tone="quiet">Not checked</Status>}><div className="space-y-4">
            <Told row={row} kind={kind} />
            {kind === "identity" && !!team && <p className="text-sm text-muted-foreground">Only your company's main account can see ID documents and check them.</p>}
            {kind === "identity" && !team && row.identity.service && !result && <p className="text-sm text-muted-foreground">{row.identity.status ? "Didit hasn't given a result yet." : "They haven't done the ID check yet."}</p>}
            <Found row={row} kind={kind} />
            {row.status === "submitted" && !(kind === "identity" && team) && <Button variant="outline" onClick={() => setChecking(kind)}>{result ? "Check again" : kind === "identity" ? "Record ID check" : kind === "work" ? "Record work check" : "Record guarantor check"}</Button>}
          </div></Section>)}
          {!row.consentAt && <Section flush><Empty icon={FileText} title="Nothing to check yet">Their answers and documents show here once they start.</Empty></Section>}
        </div>
        <div className="min-w-0 space-y-6">
          <Section title="Where it stands" action={<Status tone={state.tone}>{state.label}</Status>}><div className="space-y-4">
            <p className="text-sm">{next}</p>
            {row.status === "changes" && row.requestNote && <p className="break-words rounded-lg bg-slate-100 p-3 text-sm"><span className="text-muted-foreground">You asked: </span>{row.requestNote}</p>}
            {row.reviewMessage && <p className="break-words rounded-lg bg-slate-100 p-3 text-sm"><span className="text-muted-foreground">They asked you to look again: </span>{row.reviewMessage}</p>}
            {row.decisionReason && <p className="break-words rounded-lg bg-slate-100 p-3 text-sm"><span className="text-muted-foreground">Your private reason: </span>{row.decisionReason}</p>}
            {row.overrideReason && <p className="break-words rounded-lg bg-slate-100 p-3 text-sm"><span className="text-muted-foreground">Approved without every check because: </span>{row.overrideReason}</p>}
            {deciding && <>
              {notPassed.length > 0 && !unchecked.length && <Warning>Not passed: {notPassed.map(({ kind }) => CHECKS[kind].toLowerCase()).join(", ")}.</Warning>}
              <div className="flex flex-col gap-2">
                <Button variant={unchecked.length ? "outline" : "default"} onClick={() => ask({ act: "approve", title: `Approve ${row.name}?`, confirm: "Approve", body: "This creates their account and lease, sets their rent dates and emails them how to sign in.", facts,
                  reason: notPassed.length ? { label: `Not passed: ${notPassed.map(({ kind }) => CHECKS[kind].toLowerCase()).join(", ")}. Why approve anyway?`, hint: "At least 10 characters. This is kept with the application.", min: 10 } : undefined })}>Approve</Button>
                {row.correctionsLeft > 0 && <Button variant="outline" onClick={() => setAsking(true)}>Ask for more</Button>}
                <Button variant="ghost" className="text-destructive hover:text-destructive" onClick={() => ask({ act: "reject", title: `Turn down ${row.name}?`, confirm: "Turn down", danger: true, body: "They get a polite email without your reason, and can ask you once to look again. The unit becomes free.", facts: facts.slice(0, 2), reason: { label: "Your private reason", hint: "Only your company sees this.", min: 5 } })}>Turn down</Button>
              </div></>}
            {(waiting || row.status === "expired") && <Button variant="outline" className="w-full" disabled={act.isPending} onClick={() => act.mutate({ act: "link" })}>{act.isPending && !question ? "Sending…" : "Send link again"}</Button>}
            {row.status === "rejected" && !team && <Button variant="outline" className="w-full" onClick={() => ask({ act: "reopen", title: `Look at ${row.name}'s application again?`, confirm: "Open again", body: "This holds the unit for them again, if it's still empty.", facts: facts.slice(0, 2) })}>Look at it again</Button>}
            {(waiting || (row.status === "submitted" && !!team)) && <Button variant="ghost" className="w-full text-destructive hover:text-destructive" onClick={() => ask({ act: "cancel", title: `Cancel ${row.name}'s application?`, confirm: "Cancel application", danger: true, body: "Their link stops working, they're told by email, and the unit becomes free.", facts: facts.slice(0, 2) })}>Cancel application</Button>}
            {row.tenantId && !approved && <Button asChild variant="outline" className="w-full"><Link href={`/tenants/${row.tenantId}`}>View tenant</Link></Button>}
            {!question && <SaveError error={act.error} />}
            {row.deletedOn && <p className="text-sm text-muted-foreground">Their details and documents are deleted on {showDate(row.deletedOn)}.</p>}
          </div></Section>
          <Section title="The offer"><Facts className="-my-2.5" items={[["Unit", `${row.propertyName}, ${unitName(row.unitNumber)}`], ["Rent", rentText(row.rentAmount, row.rentFrequency)], ["Lease starts", showDate(row.startDate)], ["Lease ends", row.endDate ? showDate(row.endDate) : "No end date"], !!row.depositAmount && ["Deposit", money(row.depositAmount)], ["Email", row.email], !!(row.answers.about?.phone || row.phone) && ["Phone", phone(row.answers.about?.phone || row.phone!)], ["Invited", showDate(row.createdAt)]]} /></Section>
        </div>
      </div>
      <RecordCheck row={row} kind={checking} onClose={() => setChecking(null)} />
      <AskForMore row={row} open={asking} onClose={() => setAsking(false)} onDone={sentOr("Sent. They have a fresh week to reply.")} />
      <Confirm question={question} pending={act.isPending} error={act.error} onClose={() => setQuestion(null)} run={(reason) => question && act.mutate({ act: question.act, reason })} />
    </>;
  };
  return (
    <div className="app-container">
      <Header title={row?.name ?? "Applicant"} subtitle={row && `${row.propertyName}, ${unitName(row.unitNumber)}`} showBack />
      <Page>{missing ? <Section flush><Empty icon={SearchX} title="Application not found" action={<Button asChild variant="outline"><Link href="/applicants">See all applicants</Link></Button>}>It may have been withdrawn or deleted, or it's for a property you don't look after.</Empty></Section>
        : row ? body() : <Section flush><Loaded queries={[query]} what="this application" rows={5}>{null}</Loaded></Section>}</Page>
    </div>
  );
}
