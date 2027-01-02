import { CheckCircle2, Printer } from "lucide-react";
import { Facts, Panel } from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { money, showDate, showMonth, words } from "@/lib/format";

export type ReceiptData = { id: string; tenant: string; place: string; period: string; amount: string | number; method: string; reference?: string | null; date: string; /** What is still owed for the same rent, if known. */ left?: number | null };

export function ReceiptBody({ receipt }: { receipt: ReceiptData }) {
  return (
    <div>
      <div className="mb-4 text-center">
        <CheckCircle2 className="mx-auto h-9 w-9 text-green-700" aria-hidden />
        <p className="mt-2 text-sm text-muted-foreground">Payment received</p>
        <p className="font-display text-[28px] font-semibold tabular-nums leading-tight">{money(receipt.amount)}</p>
      </div>
      <Facts items={[
        ["From", receipt.tenant], ["For", receipt.place], ["Rent due", showMonth(receipt.period)], ["Received", showDate(receipt.date)],
        ["Method", words(receipt.method)], !!receipt.reference && ["Reference", receipt.reference],
        receipt.left !== undefined && receipt.left !== null && ["Left to pay on this rent", money(receipt.left)], ["Record", receipt.id.slice(0, 8).toUpperCase()],
      ]} />
    </div>
  );
}
export const PrintReceipt = () => <Button variant="outline" onClick={() => window.print()}><Printer aria-hidden />Print or save as PDF</Button>;

export const ReceiptPanel = ({ receipt, onClose }: { receipt: ReceiptData | null; onClose: () => void }) => (
  <Panel open={!!receipt} onClose={onClose} title="Payment receipt" className="print-alone" footer={<><PrintReceipt /><Button onClick={onClose}>Close</Button></>}>{receipt && <ReceiptBody receipt={receipt} />}</Panel>
);
