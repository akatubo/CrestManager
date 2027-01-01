import { useState } from "react";
import { Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** An applicant's private link, shown only when it couldn't be emailed. */
export function LinkToSend({ name, link }: { name: string; link: string | null }) {
  const [said, setSaid] = useState("");
  if (!link) return <p role="alert" className="text-sm text-red-700">The email couldn't be sent, and the app's own address isn't set up, so there is no link to copy. Ask whoever looks after CrestManager to set APP_URL.</p>;
  return (
    <div className="space-y-2 text-sm">
      <p>The email couldn't be sent. Copy this link and send it to {name} yourself. <strong>Only send it to them:</strong> it opens their details.</p>
      <div className="flex gap-2"><Input readOnly aria-label={`${name}'s private link`} value={link} onFocus={(event) => event.target.select()} /><Button type="button" variant="outline" onClick={() => navigator.clipboard.writeText(link).then(() => setSaid("Copied"), () => setSaid("Couldn't copy. Select the link and copy it."))}><Copy aria-hidden />Copy</Button></div>
      <p role="status" className="text-muted-foreground">{said}</p>
    </div>
  );
}
