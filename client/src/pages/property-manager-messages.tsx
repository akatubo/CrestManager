import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { MessageCircle, PenLine, Reply } from "lucide-react";
import { Empty, Field, Loaded, Page, Panel, SaveError, Section, Status, selectClass } from "@/components/app/ui";
import { useFinanceAction } from "@/components/finance/shared";
import { Header } from "@/components/layout/header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/use-auth";
import { count, showTime } from "@/lib/format";
import { showFirstProblem } from "@/lib/forms";
import type { Message } from "@shared/schema";

type Row = Message & { senderName: string; receiverName: string };
type Contact = { id: string; name: string; about: string };

function Write({ contacts, replyTo, done }: { contacts: Contact[]; replyTo?: Row; done: () => void }) {
  const [receiverId, setReceiver] = useState(replyTo?.senderId ?? "");
  const [subject, setSubject] = useState(!replyTo?.subject ? "" : /^re:/i.test(replyTo.subject) ? replyTo.subject : `Re: ${replyTo.subject}`);
  const [content, setContent] = useState(""), [tried, setTried] = useState(false);
  const send = useFinanceAction({ success: "Message sent", onSuccess: done, quiet: true });
  // A landlord or someone with two units is listed once.
  const people = contacts.filter((person, i) => contacts.findIndex((other) => other.id === person.id) === i);
  const problems = { to: !receiverId && "Choose who this is for.", subject: !replyTo && !subject.trim() && "Say what this is about.", content: !content.trim() && "Write your message." };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setTried(true);
    if (problems.to || problems.subject || problems.content) return showFirstProblem(event);
    send.mutate({ url: "/api/messages", body: { receiverId, subject: subject.trim() || undefined, content: content.trim() } });
  };
  return (
    <form noValidate className="space-y-4" onSubmit={submit}>
      {replyTo ? <blockquote className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded-lg bg-slate-100 p-3 text-sm">{replyTo.content}</blockquote> : <>
        <Field label="To" error={tried && problems.to}>{(props) => <select {...props} className={selectClass} value={receiverId} onChange={(event) => setReceiver(event.target.value)}><option value="">Choose…</option>{people.map((person) => <option key={person.id} value={person.id}>{person.name} ({person.about})</option>)}</select>}</Field>
        <Field label="Subject" error={tried && problems.subject}>{(props) => <Input {...props} maxLength={200} value={subject} onChange={(event) => setSubject(event.target.value)} />}</Field></>}
      <Field label="Message" error={tried && problems.content}>{(props) => <Textarea {...props} rows={6} value={content} onChange={(event) => setContent(event.target.value)} />}</Field>
      <SaveError error={send.error} />
      <Button type="submit" className="w-full" disabled={send.isPending}>{send.isPending ? "Sending…" : "Send"}</Button>
    </form>
  );
}

export default function PropertyManagerMessages() {
  const { user } = useAuth();
  const messages = useQuery<Row[]>({ queryKey: ["/api/messages"] });
  const contacts = useQuery<Contact[]>({ queryKey: ["/api/contacts"] });
  const [open, setOpen] = useState<"new" | Row | null>(null);
  const read = useFinanceAction({ success: "Marked as read" });
  const close = () => setOpen(null), replyTo = open && open !== "new" ? open : undefined;
  const isNew = (message: Row) => !message.isRead && message.senderId !== user?.id;
  const unread = messages.data?.filter(isNew).length ?? 0;
  return (
    <div className="app-container">
      <Header title="Messages" showBack action={<Button disabled={!contacts.data?.length} onClick={() => setOpen("new")}><PenLine aria-hidden /><span className="sm:hidden">New</span><span className="hidden sm:inline">New message</span></Button>} />
      <Page className="max-w-4xl">
        <Section title="All messages" note={messages.data && (unread ? count(unread, "unread message") : "Nothing unread")} flush>
          <Loaded queries={[messages]} what="your messages">{messages.data?.length ? <ul className="divide-y">{messages.data.map((message) => {
            const mine = message.senderId === user?.id, fresh = isNew(message);
            return <li key={message.id} className={fresh ? "bg-brand-50 px-4 py-4" : "px-4 py-4"}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1"><h3 className="min-w-0 break-words font-semibold">{message.subject || "No subject"}</h3>{fresh && <Status tone="info">Unread</Status>}</div>
              <p className="text-sm text-muted-foreground">{mine ? `You, to ${message.receiverName}` : `From ${message.senderName}`} · {showTime(message.createdAt)}</p>
              <p className="mt-2 max-w-prose whitespace-pre-wrap break-words text-sm">{message.content}</p>
              {!mine && <div className="mt-2 flex flex-wrap gap-2"><Button size="sm" variant="outline" aria-label={`Reply to ${message.senderName}`} onClick={() => setOpen(message)}><Reply aria-hidden />Reply</Button>
                {fresh && <Button size="sm" variant="ghost" disabled={read.isPending} onClick={() => read.mutate({ method: "PATCH", url: `/api/messages/${message.id}/read`, body: {} })}>Mark as read</Button>}</div>}
            </li>;
          })}</ul> : <Empty icon={MessageCircle} title="No messages yet">{contacts.data?.length ? user?.role === "landlord" ? "Use New message to write to whoever looks after your properties." : "Use New message to write to a tenant, landlord or colleague." : "Messages people send you will appear here."}</Empty>}</Loaded>
        </Section>
      </Page>
      <Panel open={!!open} onClose={close} title={replyTo ? `Reply to ${replyTo.senderName}` : "New message"} description={replyTo?.subject || undefined}>
        {open && <Write key={replyTo?.id ?? "new"} contacts={contacts.data ?? []} replyTo={replyTo} done={close} />}
      </Panel>
    </div>
  );
}
