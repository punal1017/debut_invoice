/**
 * Vendor ledger and period summaries. Pure — the loader in ledger-load.ts feeds
 * it. Amounts are integer paise of INVOICE VALUE (taxable + GST), so a vendor's
 * balance is what we still owe them before TDS.
 */
import { financialYear } from "./naming";

export interface LedgerPayment {
  id: string;
  paidAt: Date;
  grossPaise: number;
  tdsPaise: number;
  cashPaise: number;
  method: string | null;
  reference: string | null;
}

export interface LedgerInvoice {
  id: string;
  reference: string | null;
  invoiceNumber: string | null;
  vendorKey: string;
  vendorName: string;
  categoryName: string;
  invoiceDate: Date;
  valuePaise: number;
  approvedPaise: number;
  status: string;
  closedAt: Date | null;
  payments: LedgerPayment[];
}

export type EntryKind = "INVOICE" | "PAYMENT" | "CLOSED";

export interface LedgerEntry {
  date: Date;
  kind: EntryKind;
  vendorKey: string;
  vendorName: string;
  invoiceId: string;
  reference: string | null;
  invoiceNumber: string | null;
  narration: string;
  /** Invoice value added to what we owe (credit). */
  invoicedPaise: number;
  /** Invoice value settled or written off (debit). */
  settledPaise: number;
  tdsPaise: number;
  cashPaise: number;
  /** Running balance owed to the vendor after this entry. */
  balancePaise: number;
}

export interface DateRange {
  from: Date | null;
  to: Date | null;
}

const IST = "+05:30";

/** "2026-10-05" → that day's start in IST. */
export function parseDay(s: string | null | undefined, endOfDay = false): Date | null {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T${endOfDay ? "23:59:59.999" : "00:00:00"}${IST}`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** The invoice's own date when it is a real date, otherwise the upload date. */
export function invoiceDateOf(extracted: string | null | undefined, fallback: Date): Date {
  const m = extracted?.match(/^\d{4}-\d{2}-\d{2}/);
  return (m && parseDay(m[0])) || fallback;
}

const ymd = (d: Date) => new Date(d.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);

/** Quick period choices, in IST. */
export function presetRange(preset: string, now = new Date()): { from: string; to: string } | null {
  const today = ymd(now);
  const [y, m] = today.split("-").map(Number) as [number, number];
  const pad = (n: number) => String(n).padStart(2, "0");
  const lastDay = (yy: number, mm: number) => new Date(Date.UTC(yy, mm, 0)).getUTCDate();
  const fyStart = m >= 4 ? y : y - 1;
  switch (preset) {
    case "month": return { from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${lastDay(y, m)}` };
    case "lastmonth": {
      const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1;
      return { from: `${py}-${pad(pm)}-01`, to: `${py}-${pad(pm)}-${lastDay(py, pm)}` };
    }
    case "fy": return { from: `${fyStart}-04-01`, to: `${fyStart + 1}-03-31` };
    case "lastfy": return { from: `${fyStart - 1}-04-01`, to: `${fyStart}-03-31` };
    default: return null;
  }
}

const KIND_ORDER: Record<EntryKind, number> = { INVOICE: 0, PAYMENT: 1, CLOSED: 2 };

/**
 * Every ledger movement for the given invoices, oldest first per vendor, with a
 * running balance. `opening` is each vendor's balance just before `range.from`;
 * `entries` holds only movements inside the range.
 */
export function buildLedger(invoices: LedgerInvoice[], range: DateRange = { from: null, to: null }) {
  const all: Omit<LedgerEntry, "balancePaise">[] = [];
  for (const inv of invoices) {
    const base = { vendorKey: inv.vendorKey, vendorName: inv.vendorName, invoiceId: inv.id, reference: inv.reference, invoiceNumber: inv.invoiceNumber };
    all.push({ ...base, date: inv.invoiceDate, kind: "INVOICE", narration: `Invoice${inv.invoiceNumber ? " " + inv.invoiceNumber : ""} · ${inv.categoryName}`, invoicedPaise: inv.valuePaise, settledPaise: 0, tdsPaise: 0, cashPaise: 0 });
    for (const p of inv.payments) {
      all.push({ ...base, date: p.paidAt, kind: "PAYMENT", narration: `Payment${p.method ? " via " + p.method : ""}${p.reference ? " · " + p.reference : ""}`, invoicedPaise: 0, settledPaise: p.grossPaise, tdsPaise: p.tdsPaise, cashPaise: p.cashPaise });
    }
    const paid = inv.payments.reduce((a, p) => a + p.grossPaise, 0);
    if (inv.status === "CLOSED" && inv.closedAt && inv.valuePaise - paid > 0) {
      all.push({ ...base, date: inv.closedAt, kind: "CLOSED", narration: "Closed short — balance written off", invoicedPaise: 0, settledPaise: inv.valuePaise - paid, tdsPaise: 0, cashPaise: 0 });
    }
  }
  all.sort((a, b) =>
    a.vendorName.localeCompare(b.vendorName) || a.vendorKey.localeCompare(b.vendorKey) ||
    a.date.getTime() - b.date.getTime() || KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);

  const running = new Map<string, number>();
  const opening = new Map<string, number>();
  const entries: LedgerEntry[] = [];
  for (const e of all) {
    const bal = (running.get(e.vendorKey) ?? 0) + e.invoicedPaise - e.settledPaise;
    running.set(e.vendorKey, bal);
    const t = e.date.getTime();
    if (range.from && t < range.from.getTime()) { opening.set(e.vendorKey, bal); continue; }
    if (range.to && t > range.to.getTime()) continue;
    entries.push({ ...e, balancePaise: bal });
  }
  const sum = (f: (e: LedgerEntry) => number) => entries.reduce((a, e) => a + f(e), 0);
  return {
    entries,
    opening,
    totals: { invoicedPaise: sum((e) => e.invoicedPaise), settledPaise: sum((e) => e.settledPaise), tdsPaise: sum((e) => e.tdsPaise), cashPaise: sum((e) => e.cashPaise) },
  };
}

export type GroupBy = "month" | "fy" | "vendor" | "category";

export interface SummaryRow {
  key: string;
  label: string;
  count: number;
  invoicedPaise: number;
  approvedPaise: number;
  paidPaise: number;
  tdsPaise: number;
  balancePaise: number;
}

/** Invoices grouped for HR's review, by the invoice date. Balance = value − paid − written off. */
export function summarize(invoices: LedgerInvoice[], by: GroupBy, range: DateRange = { from: null, to: null }): SummaryRow[] {
  const rows = new Map<string, SummaryRow>();
  for (const inv of invoices) {
    const t = inv.invoiceDate.getTime();
    if ((range.from && t < range.from.getTime()) || (range.to && t > range.to.getTime())) continue;
    const key = by === "month" ? ymd(inv.invoiceDate).slice(0, 7) : by === "fy" ? financialYear(inv.invoiceDate) : by === "vendor" ? inv.vendorKey : inv.categoryName;
    const label = by === "vendor" ? inv.vendorName : by === "fy" ? `FY ${key}` : key;
    const r = rows.get(key) ?? { key, label, count: 0, invoicedPaise: 0, approvedPaise: 0, paidPaise: 0, tdsPaise: 0, balancePaise: 0 };
    const paid = inv.payments.reduce((a, p) => a + p.grossPaise, 0);
    r.count += 1;
    r.invoicedPaise += inv.valuePaise;
    r.approvedPaise += inv.approvedPaise;
    r.paidPaise += paid;
    r.tdsPaise += inv.payments.reduce((a, p) => a + p.tdsPaise, 0);
    r.balancePaise += inv.status === "CLOSED" ? 0 : inv.valuePaise - paid;
    rows.set(key, r);
  }
  const out = [...rows.values()];
  return by === "month" || by === "fy" ? out.sort((a, b) => a.key.localeCompare(b.key)) : out.sort((a, b) => b.invoicedPaise - a.invoicedPaise);
}
