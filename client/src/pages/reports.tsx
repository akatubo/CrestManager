import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { BarChart3, ChevronLeft, ChevronRight, Download } from "lucide-react";
import { Empty, Loaded, Page, PropertyFilter, Section, TextLink } from "@/components/app/ui";
import { Header } from "@/components/layout/header";
import { Button } from "@/components/ui/button";
import { useAccess } from "@/hooks/use-auth";
import { opens } from "@/lib/access";
import { count, money, shiftMonth, showMonth, thisMonth } from "@/lib/format";
import { isOpenRepair, useRepairs } from "@/lib/records";
import type { FinancialSummary } from "@shared/schema";

export function exportCsv(filename: string, rows: Array<Record<string, unknown>>) {
  if (!rows.length) return;
  const keys = Object.keys(rows[0]);
  // A cell that starts like a formula is kept as text, so a spreadsheet never runs it.
  const cell = (value: unknown) => { const text = String(value ?? ""); return `"${(typeof value === "string" && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`; };
  const csv = [keys.join(","), ...rows.map((row) => keys.map((key) => cell(row[key])).join(","))].join("\n");
  const link = document.createElement("a"); link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" })); link.download = filename; link.click(); URL.revokeObjectURL(link.href);
}

export default function Reports() {
  const access = useAccess(), { team, sees, downloads } = access;
  const seesRepairs = opens(access, "/maintenance"), seesSummary = sees("rent", "income", "occupancy");
  // The files hold rent, income and occupancy together, so they need all three.
  const canExport = downloads("rent", "income", "occupancy");
  const [month, setMonth] = useState(thisMonth()), [property, setProperty] = useState("");
  const summary = useQuery<FinancialSummary>({ queryKey: [month === thisMonth() ? "/api/financial-summary" : `/api/financial-summary?period=${month}`], enabled: seesSummary }), repairs = useRepairs();
  const figures = summary.data, one = figures?.properties.find((row) => row.propertyId === property), shown = property ? one : figures?.totals;
  const before = !property && sees("income") ? figures?.previousTotals?.netOperatingIncome : undefined, change = before && figures ? ((figures.totals.netOperatingIncome - before) / Math.abs(before)) * 100 : null;
  const lines = ([
    ["Income received", shown?.collectedRent, "Rent, shortlets and hotels", sees("income")],
    ["Rent expected", shown?.expectedRent, "Due in the month", sees("rent")],
    ["Rent still owed", shown?.outstandingBalance, `Everything unpaid up to ${showMonth(month)}`, sees("rent")],
    ["Running costs", shown?.operatingExpenses, "Approved expenses", sees("income")],
    ["Repairs", shown?.maintenanceCosts, "Cost of finished repairs", sees("income")],
  ] as const).filter((line) => line[3]);
  const download = (kind: "summary" | "properties") => !figures ? undefined : kind === "properties"
    ? exportCsv(`crestmanager-properties-${month}.csv`, figures.properties.map((row) => ({ property: row.propertyName, totalUnits: row.totalUnits, occupiedUnits: row.occupiedUnits, collectedRent: row.collectedRent, outstandingBalance: row.outstandingBalance, operatingExpenses: row.operatingExpenses, maintenanceCosts: row.maintenanceCosts, netOperatingIncome: row.netOperatingIncome })))
    : exportCsv(`crestmanager-summary-${month}.csv`, [{ period: figures.period.label, collectedRent: figures.totals.collectedRent, expectedRent: figures.totals.expectedRent, outstandingBalance: figures.totals.outstandingBalance, operatingExpenses: figures.totals.operatingExpenses, maintenanceCosts: figures.totals.maintenanceCosts, netOperatingIncome: figures.totals.netOperatingIncome, occupancyRate: figures.occupancy?.rate }]);
  const rows = (figures?.properties ?? []).filter((row) => !property || row.propertyId === property);
  const columns = ([["Let", (row) => row.totalUnits ? `${row.occupiedUnits} of ${row.totalUnits}` : "—", sees("occupancy")], ["Income", (row) => money(row.collectedRent), sees("income")], ["Still owed", (row) => money(row.outstandingBalance), sees("rent")], ["Costs", (row) => money((row.operatingExpenses ?? 0) + (row.maintenanceCosts ?? 0)), sees("income")], ["Left over", (row) => money(row.netOperatingIncome), sees("income")]] as [string, (row: FinancialSummary["properties"][number]) => string, boolean][]).filter((column) => column[2]);
  return (
    <div className="app-container">
      <Header title="Reports" showBack action={canExport && <Button disabled={!figures} onClick={() => download("summary")}><Download aria-hidden /><span className="sm:hidden">Download</span><span className="hidden sm:inline">Download summary</span></Button>} />
      <Page>
        {!seesSummary ? <Section flush><Empty icon={BarChart3} title="The summary isn't shared with you">{team?.companyName} decides which figures each person sees. Anything else you can open is in the menu.</Empty></Section> : <>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center rounded-md border border-input bg-card"><Button size="icon" variant="ghost" aria-label={`Show ${showMonth(shiftMonth(month, -1))}`} onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft aria-hidden /></Button><span aria-live="polite" className="min-w-36 text-center text-sm font-semibold">{showMonth(month)}</span><Button size="icon" variant="ghost" aria-label={`Show ${showMonth(shiftMonth(month, 1))}`} disabled={month >= thisMonth()} onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight aria-hidden /></Button></div>
            <PropertyFilter properties={(figures?.properties ?? []).map((row) => ({ id: row.propertyId, name: row.propertyName }))} value={property} onChange={setProperty} />
          </div>
          <Section title={property ? one?.propertyName ?? "Property" : "All properties"} note={showMonth(month)}><Loaded queries={[summary]} what="the figures">
            {sees("income") && <div className="mb-4"><p className="text-sm text-muted-foreground">Left after expenses and repairs</p><p className="font-display text-[28px] font-semibold tabular-nums leading-tight">{money(shown?.netOperatingIncome)}</p>{change !== null && <p className="text-sm text-muted-foreground">{change >= 0 ? "Up" : "Down"} {Math.abs(change).toFixed(1)}% on the month before</p>}</div>}
            <dl className="divide-y border-t">{lines.map(([label, value, note]) => <div key={label} className="flex items-baseline justify-between gap-4 py-2.5"><dt><span className="font-medium">{label}</span><span className="block text-sm text-muted-foreground">{note}</span></dt><dd className="font-semibold tabular-nums">{money(value)}</dd></div>)}
              {seesRepairs && !property && <div className="flex items-baseline justify-between gap-4 py-2.5"><dt className="font-medium">Repairs open now</dt><dd className="font-semibold tabular-nums">{repairs.data ? repairs.data.filter(isOpenRepair).length : "—"}</dd></div>}</dl>
          </Loaded></Section>
          <Section title="By property" flush action={canExport && <Button size="sm" variant="ghost" disabled={!rows.length} onClick={() => download("properties")}><Download aria-hidden />Download</Button>}><Loaded queries={[summary]} what="the figures">{rows.length ? <>
            <ul className="divide-y md:hidden">{rows.map((row) => <li key={row.propertyId} className="px-4 py-3"><Link href={`/properties/${row.propertyId}`} className="break-words font-semibold underline-offset-4 hover:underline">{row.propertyName}</Link><dl className="mt-1 text-sm">{columns.map(([label, show]) => <div key={label} className="flex justify-between gap-4 py-1"><dt className="text-muted-foreground">{label}</dt><dd className="font-medium tabular-nums">{show(row)}</dd></div>)}</dl></li>)}</ul>
            <table className="hidden w-full text-sm md:table"><thead className="bg-slate-50 text-muted-foreground"><tr><th scope="col" className="px-4 py-2.5 text-left font-medium">Property</th>{columns.map(([label]) => <th key={label} scope="col" className="px-4 py-2.5 text-right font-medium">{label}</th>)}</tr></thead>
              <tbody className="divide-y">{rows.map((row) => <tr key={row.propertyId}><th scope="row" className="px-4 py-3 text-left font-semibold"><Link href={`/properties/${row.propertyId}`} className="underline-offset-4 hover:underline">{row.propertyName}</Link></th>{columns.map(([label, show]) => <td key={label} className="px-4 py-3 text-right tabular-nums">{show(row)}</td>)}</tr>)}</tbody></table></> : <Empty icon={BarChart3} title="No properties yet" />}</Loaded></Section>
          <p className="text-sm text-muted-foreground">Only confirmed and approved money is counted. {count(rows.length, "property", "properties")} in this report.</p>
        </>}
        {(opens(access, "/shortlets/reports") || opens(access, "/statement")) && <div className="flex flex-wrap gap-x-6">{opens(access, "/shortlets/reports") && <TextLink href="/shortlets/reports">Shortlet reports</TextLink>}{opens(access, "/statement") && <TextLink href="/statement">Landlord statements</TextLink>}{opens(access, "/hotels") && <TextLink href="/hotels">Hotel figures</TextLink>}</div>}
      </Page>
    </div>
  );
}
