import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { PenLine, Reply } from "lucide-react";
import { QueryState, selectClass, useFinanceAction } from "@/components/finance/shared";
import { Header } from "@/components/layout/header";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { Field } from "@/components/shortlets/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/use-auth";
import type { Message } from "@shared/schema";

type Row = Message & { senderName: string; receiverName: string };
type Contact = { id: string; name: string; about: string };

function Write({ contacts, replyTo, done }: { contacts: Contact[]; replyTo?: Row; done: () => void }) {
  const [receiverId, setReceiver] = useState(replyTo?.senderId ?? "");
  const [subject, setSubject] = useState(!replyTo?.subject ? "" : /^re:/i.test(replyTo.subject) ? replyTo.subject : `Re: ${replyTo.subject}`);
  const [content, setContent] = useState("");
  const send = useFinanceAction({ success: "Message sent", onSuccess: done });
  // A landlord or someone with two units is listed once.
  const people = contacts.filter((person, i) => contacts.findIndex((other) => other.id === person.id) === i);
  return (
    <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); send.mutate({ url: "/api/messages", body: { receiverId, subject: subject.trim() || undefined, content: content.trim() } }); }}>
      {!replyTo && <div className="grid gap-4 sm:grid-cols-2">
        <Field id="to" label="To"><select id="to" required className={selectClass} value={receiverId} onChange={(event) => setReceiver(event.target.value)}><option value="">Choose…</option>{people.map((person) => <option key={person.id} value={person.id}>{person.name} ({person.about})</option>)}</select></Field>
        <Field id="subject" label="Subject" required maxLength={200} value={subject} onChange={(event) => setSubject(event.target.value)} /></div>}
      <div><Label htmlFor="content">{replyTo ? `Reply to ${replyTo.senderName}` : "Message"}</Label><Textarea id="content" required rows={4} value={content} onChange={(event) => setContent(event.target.value)} /></div>
      <div className="flex gap-2"><Button type="submit" size="sm" disabled={send.isPending || !content.trim()}>{send.isPending ? "Sending…" : "Send"}</Button><Button type="button" size="sm" variant="outline" onClick={done}>Cancel</Button></div>
    </form>
  );
}

export default function PropertyManagerMessages() {
  const { user } = useAuth();
  const messages = useQuery<Row[]>({ queryKey: ["/api/messages"] });
  const contacts = useQuery<Contact[]>({ queryKey: ["/api/contacts"] });
  const [open, setOpen] = useState<string | null>(null);
  const read = useFinanceAction({ success: "Marked as read" });
  const close = () => setOpen(null);
  return (
    <div className="app-container">
      <Header title="Messages" showBack bgColor="bg-manager" />
      <main className="mx-auto max-w-3xl space-y-4 px-4 py-6 pb-24">
        {open === "new" ? <Card><CardContent className="p-5"><Write contacts={contacts.data ?? []} done={close} /></CardContent></Card>
          : <Button disabled={!contacts.data?.length} onClick={() => setOpen("new")}><PenLine className="mr-2 h-4 w-4" />New message</Button>}
        <QueryState query={messages} empty={!messages.data?.length && "No messages yet."}>
          <ul className="space-y-3">{messages.data?.map((message) => {
            const mine = message.senderId === user?.id, unread = !message.isRead && !mine;
            return <li key={message.id}><Card className={unread ? "border-2 border-blue-700" : ""}><CardContent className="space-y-3 p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3"><h2 className="min-w-0 break-words font-medium">{message.subject || "No subject"}</h2><span className="text-xs text-slate-600">{new Date(message.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</span></div>
              <p className="text-sm text-slate-600">{mine ? `You, to ${message.receiverName}` : `From ${message.senderName}`}</p>
              <p className="whitespace-pre-wrap break-words text-sm">{message.content}</p>
              {open === message.id ? <Write contacts={[]} replyTo={message} done={close} /> : !mine && <div className="flex gap-2">
                <Button size="sm" variant={unread ? "default" : "outline"} onClick={() => setOpen(message.id)}><Reply className="mr-1 h-4 w-4" />Reply</Button>
                {unread && <Button size="sm" variant="outline" disabled={read.isPending} onClick={() => read.mutate({ method: "PATCH", url: `/api/messages/${message.id}/read`, body: {} })}>Mark as read</Button>}</div>}
            </CardContent></Card></li>;
          })}</ul>
        </QueryState>
      </main>
      <BottomNavigation role="property_manager" active="" />
    </div>
  );
}
