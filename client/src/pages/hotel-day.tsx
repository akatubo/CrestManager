import { useState, type ChangeEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation, useParams, useSearch } from "wouter";
import { Check, FileSpreadsheet } from "lucide-react";
import { FinancePage, QueryState, naira, selectClass, showDate, useFinanceAction } from "@/components/finance/shared";
import { Problems, SaveButton, isDay, useCheckedSave, type HotelMonth } from "@/components/hotels/shared";
import { Field } from "@/components/shortlets/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { readSheets } from "@/lib/spreadsheet";
import { CATEGORIES, LEDGERS, REPORTS, ReportError, readReport, type Category, type DayFigures, type LedgerName, type Ledgers, type ManagerFigures, type Report, type Transaction } from "@shared/hotel";
import { addDays, lagosDate } from "@shared/rent";

const MAIN = [["rooms", "Rooms in the hotel"], ["outOfOrder", "Out of order"], ["sold", "Rooms occupied"], ["roomRevenue", "Room revenue (₦)"]] as const;
const MORE = [["arrivals", "Arrivals"], ["departures", "Departures"], ["stayovers", "Stayovers"], ["noShows", "No-shows"], ["cancellations", "Cancellations"]] as const;
type Key = keyof ManagerFigures;
type Typed = Partial<Record<Key, string>>;
const asText = (figures: ManagerFigures) => Object.fromEntries([...MAIN, ...MORE].map(([key]) => [key, figures[key] === null ? "" : String(figures[key])])) as Record<Key, string>;
const cell = "px-3 py-2 text-right whitespace-nowrap";

function Transactions({ rows, known, chosen, choose, canEdit }: { rows: Transaction[]; known: Map<string, Category>; chosen: Record<string, Category>; choose: (code: string, category: Category) => void; canEdit: boolean }) {
  const fresh = canEdit ? rows.filter((row) => !known.has(row.code)) : [];
  return <>
    {fresh.length > 0 && <Card className="border-blue-300"><CardContent className="space-y-3 p-5">
      <div><h2 className="font-semibold">What do these codes mean?</h2><p className="text-sm text-slate-600">You only do this once for each code. Later reports will use your answers.</p></div>
      {fresh.map((row) => <div key={row.code} className="grid items-center gap-2 text-sm sm:grid-cols-2">
        <label htmlFor={`new-${row.code}`} className="min-w-0 break-words"><span className="font-medium">{row.code}</span> {row.description}</label>
        <select id={`new-${row.code}`} required className={selectClass} value={chosen[row.code] ?? ""} onChange={(event) => choose(row.code, event.target.value as Category)}>
          <option value="" disabled>Choose</option>{Object.entries(CATEGORIES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
      </div>)}
    </CardContent></Card>}
    <Card><CardContent className="overflow-x-auto p-0"><table className="w-full text-sm">
      <caption className="px-3 py-3 text-left font-semibold">Transactions</caption>
      <thead className="border-y bg-slate-50"><tr><th scope="col" className="px-3 py-2 text-left">Code</th><th scope="col" className={cell}>Charged</th><th scope="col" className={cell}>Paid</th></tr></thead>
      <tbody className="divide-y">{rows.map((row) => <tr key={row.code}><th scope="row" className="min-w-36 px-3 py-2 text-left font-normal"><span className="font-medium">{row.code}</span> {row.description}</th><td className={cell}>{naira(row.debit)}</td><td className={cell}>{naira(row.credit)}</td></tr>)}</tbody>
    </table></CardContent></Card>
  </>;
}

const LedgerTable = ({ ledgers }: { ledgers: Ledgers }) => (
  <Card><CardContent className="overflow-x-auto p-0"><table className="w-full text-sm">
    <caption className="px-3 py-3 text-left font-semibold">Ledger balances</caption>
    <thead className="border-y bg-slate-50"><tr><th scope="col" className="px-3 py-2 text-left">Ledger</th><th scope="col" className={cell}>Opening</th><th scope="col" className={cell}>Added</th><th scope="col" className={cell}>Taken off</th><th scope="col" className={cell}>Closing</th></tr></thead>
    <tbody className="divide-y">{(Object.keys(LEDGERS) as LedgerName[]).flatMap((name) => { const row = ledgers[name]; return row ? [<tr key={name}><th scope="row" className="min-w-32 px-3 py-2 text-left font-normal">{LEDGERS[name]}</th><td className={cell}>{naira(row.opening)}</td><td className={cell}>{naira(row.debits)}</td><td className={cell}>{naira(row.credits)}</td><td className={`${cell} font-semibold`}>{naira(row.closing)}</td></tr>] : []; })}</tbody>
  </table></CardContent></Card>
);

export default function HotelDay() {
  const { id } = useParams();
  const params = new URLSearchParams(useSearch());
  const [, go] = useLocation();
  const today = lagosDate(), asked = params.get("date");
  const [picked, setPicked] = useState<string | null>(isDay(asked) && asked <= today ? asked : null);
  const month = (picked || today).slice(0, 7);
  const query = useQuery<HotelMonth>({ queryKey: [`/api/hotels/${id}?month=${month}`], staleTime: 0, placeholderData: (old) => (old?.hotel.id === id ? old : undefined) });
  const view = query.data;
  const day = picked ?? view?.missing.first[0] ?? addDays(today, -1);
  const [typed, setTyped] = useState<Typed>({});
  const [reports, setReports] = useState<Partial<{ [K in Report["kind"]]: Extract<Report, { kind: K }> & { file: string } }>>({});
  const [errors, setErrors] = useState<string[]>([]);
  const [reading, setReading] = useState(false), [removing, setRemoving] = useState(false);
  const [chosen, setChosen] = useState<Record<string, Category>>({});
  const { save, problems, clear } = useCheckedSave("Figures saved", () => go(`/hotels/${id}`, { replace: true }));
  const remove = useFinanceAction({ success: "Figures removed", onSuccess: () => go(`/hotels/${id}`, { replace: true }) });

  const saved: DayFigures | undefined = query.isPlaceholderData ? undefined : view?.days.find((row) => row.day === day);
  const canEdit = !!view?.hotel.canEdit;
  // Anything typed or uploaded wins over what was saved before.
  const value = { ...(saved ? asText(saved) : {}), ...typed } as Typed;
  const known = new Map(view?.codes.map((row) => [row.code, row.category]));
  const transactions = reports.transactions?.transactions ?? saved?.transactions;
  const ledgers = reports.ledgers?.ledgers ?? saved?.ledgers;
  const warnings = Object.values(reports).flatMap((report) => report.problems);

  const upload = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target, files = Array.from(input.files ?? []);
    setReading(true); setErrors([]); clear();
    const failed: string[] = [], found: typeof reports = {};
    for (const file of files) {
      try {
        const sheets = (await readSheets(file)).filter((sheet) => sheet.some((row) => row.some((text) => text.trim())));
        if (!sheets.length) throw new ReportError("This file is empty");
        let read = 0, first: unknown;
        for (const sheet of sheets) {
          try {
            const report = readReport(sheet);
            if (found[report.kind]) throw new ReportError(`There are two files with a ${REPORTS[report.kind]}. Add one day at a time.`);
            Object.assign(found, { [report.kind]: { ...report, file: file.name } });
            read++;
          } catch (error) { first ??= error; }
        }
        if (!read) throw first;
      } catch (error) { failed.push(`${file.name}: ${error instanceof ReportError ? error.message : "This file couldn't be read. It may be damaged."}`); }
    }
    setReports((old) => ({ ...old, ...found }));
    if (found.manager) setTyped(asText(found.manager.manager));
    setErrors(failed); setReading(false);
    input.value = "";
  };

  const submit = () => {
    const number = (key: Key) => (value[key] ? Number(value[key]) : null);
    save.mutate({
      url: `/api/hotels/${id}/days/${day}`, method: "PUT", body: {
        ...(Object.keys(typed).length || !saved ? { manager: {
          rooms: number("rooms"), outOfOrder: number("outOfOrder") ?? 0, sold: number("sold"), roomRevenue: value.roomRevenue,
          ...Object.fromEntries(MORE.map(([key]) => [key, number(key)])),
        } } : {}),
        ...(reports.transactions ? { transactions: reports.transactions.transactions, codes: Object.entries(chosen).map(([code, category]) => ({ code, category })) } : {}),
        ...(reports.ledgers ? { ledgers: reports.ledgers.ledgers } : {}),
        confirmed: problems.length > 0,
      },
    });
  };
  const nothing = !!saved && !Object.keys(typed).length && !reports.transactions && !reports.ledgers;
  const box = ([key, label]: readonly [Key, string], required: boolean) => (
    <Field key={key} id={key} label={label} type="number" inputMode={key === "roomRevenue" ? "decimal" : "numeric"} step={key === "roomRevenue" ? "0.01" : "1"} min={key === "roomRevenue" ? undefined : key === "rooms" ? "1" : "0"}
      required={required} disabled={!canEdit} value={value[key] ?? ""} onChange={(event) => { clear(); setTyped({ ...typed, [key]: event.target.value }); }} />
  );

  return (
    <FinancePage title={canEdit ? "Daily figures" : "Figures"} subtitle={view?.hotel.name ?? "Hotel"} current="/hotels">
      <QueryState query={query}>
        {view && <form className="space-y-5" onSubmit={(event) => { event.preventDefault(); submit(); }}>
          <Card><CardContent className="space-y-4 p-5">
            <div className="sm:max-w-xs"><Field id="day" label="Which day are these figures for?" type="date" required max={today} value={day} onChange={(event) => { clear(); setRemoving(false); if (event.target.value) setPicked(event.target.value); }} /></div>
            {saved && <p className="text-sm text-slate-600">{canEdit ? `Figures for ${showDate(day)} are already saved. Anything you add replaces them.` : `Saved figures for ${showDate(day)}.`}</p>}
            {!saved && !canEdit && !query.isPlaceholderData && <p className="text-sm text-slate-600">No figures for this day.</p>}
            {canEdit && <div className="space-y-3 rounded-lg border border-dashed border-slate-400 p-4">
              <Field id="files" label="Opera reports for this day" hint="Excel (.xlsx) or CSV. Choose the Manager Report, Daily Transactions Summary and Ledger Reconciliation together, or just the ones you have. The files stay on your device; only the totals are saved.">
                <Input id="files" type="file" multiple accept=".xlsx,.csv,.txt,.tsv" aria-describedby="files-hint" disabled={reading} onChange={upload} className="h-auto cursor-pointer py-2" /></Field>
              {reading && <p role="status" className="text-sm">Reading…</p>}
              <ul className="space-y-1 text-sm">{Object.values(reports).map((report) => <li key={report.kind} className="flex items-start gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" /><span className="min-w-0 break-words"><span className="font-medium">{REPORTS[report.kind]}</span> <span className="text-slate-600">{report.file}</span></span></li>)}</ul>
              {errors.length > 0 && <Problems problems={errors} title="Some files weren't used" />}
            </div>}
          </CardContent></Card>

          {(canEdit || saved) && <Card><CardContent className="space-y-4 p-5">
            <div><h2 className="font-semibold">Rooms</h2>{canEdit && <p className="text-sm text-slate-600">Filled in from the manager report, or type them yourself.</p>}</div>
            <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] items-end gap-4 sm:grid-cols-4">{MAIN.map((entry) => box(entry, entry[0] !== "outOfOrder"))}</div>
            <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] items-end gap-4 sm:grid-cols-5">{MORE.map((entry) => box(entry, false))}</div>
          </CardContent></Card>}

          {transactions && <Transactions rows={transactions} known={known} chosen={chosen} canEdit={canEdit} choose={(code, category) => { clear(); setChosen({ ...chosen, [code]: category }); }} />}
          {ledgers && <LedgerTable ledgers={ledgers} />}

          {warnings.length + problems.length > 0 && <Problems problems={[...warnings, ...problems]} />}
          {canEdit && <div className="flex flex-wrap items-center gap-3">
            {!nothing && <SaveButton pending={save.isPending || reading} problems={problems} label={`Save ${showDate(day)}`} />}
            {saved && <Button type="button" variant="outline" aria-expanded={removing} onClick={() => setRemoving(!removing)}><FileSpreadsheet className="mr-2 h-4 w-4" />Saved on the wrong day?</Button>}
          </div>}
          {removing && saved && <div className="rounded-lg bg-slate-100 p-4 text-sm"><p className="mb-3">This removes all figures for {showDate(day)}. You can then add them to the right day.{view.hotel.hasManager && " The landlord will be told."}</p>
            <Button type="button" size="sm" variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate({ method: "DELETE", url: `/api/hotels/${id}/days/${day}`, body: undefined })}>Remove {showDate(day)}</Button></div>}
        </form>}
      </QueryState>
    </FinancePage>
  );
}
