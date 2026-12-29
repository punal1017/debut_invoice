/**
 * Bank statement (CSV) reading and matching against recorded payments. Pure and
 * AI-free: bank data never leaves this server. Amounts are integer paise.
 */

export interface StatementTxn {
  date: string; // ISO yyyy-mm-dd
  description: string;
  reference: string;
  debitPaise: number;
  creditPaise: number;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Bank dates are day-first. Returns ISO yyyy-mm-dd, or null when not a real date. */
export function parseBankDate(raw: string): string | null {
  const s = raw.trim();
  let y: number, m: number, d: number;
  let r: RegExpMatchArray | null;
  if ((r = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) { y = +r[1]!; m = +r[2]!; d = +r[3]!; }
  else if ((r = s.match(/^(\d{1,2})[/\-. ]([A-Za-z]{3})[A-Za-z]*[/\-. ](\d{2,4})$/))) { d = +r[1]!; m = MONTHS.indexOf(r[2]!.toLowerCase()) + 1; y = +r[3]!; }
  else if ((r = s.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})/))) { d = +r[1]!; m = +r[2]!; y = +r[3]!; }
  else return null;
  if (y < 100) y += 2000;
  const t = new Date(Date.UTC(y, m - 1, d));
  if (m < 1 || t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** "1,96,610.17", "₹ 2,000", "1,00,000.00 Dr" → paise. Blank → 0. */
export function parseAmountPaise(raw: string): number {
  const s = raw.replace(/[^0-9.]/g, "");
  if (!s) return 0;
  const [whole = "0", frac = ""] = s.split(".");
  return Number(whole || "0") * 100 + Number((frac + "00").slice(0, 2));
}

/** Minimal RFC-4180 CSV reader (quotes, embedded commas/newlines). */
function readCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cur = "", q = false;
  const t = text.replace(/^﻿/, "");
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!;
    if (q) {
      if (c === '"') { if (t[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(cur); rows.push(row); row = []; cur = ""; }
    else cur += c;
  }
  if (cur !== "" || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

const ALIASES = {
  date: ["date", "txn date", "transaction date", "tran date", "value date", "posting date"],
  description: ["narration", "description", "particulars", "remarks", "transaction remarks", "transaction details"],
  debit: ["debit", "withdrawal", "withdrawal amt", "withdrawals", "debit amount", "dr", "dr amount", "withdrawal amount"],
  credit: ["credit", "deposit", "deposit amt", "deposits", "credit amount", "cr", "cr amount", "deposit amount"],
  reference: ["chq./ref.no.", "chq/ref no", "ref no", "reference", "reference no", "utr", "cheque no", "chq no", "ref no./cheque no."],
};
const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9/ ]/g, "").replace(/\s+/g, " ").trim();
const find = (hdr: string[], names: string[]) => hdr.findIndex((h) => names.map(norm).includes(norm(h)));

export function parseStatement(csv: string): { txns: StatementTxn[]; errors: string[] } {
  const rows = readCsv(csv);
  let hi = -1, col = { date: -1, description: -1, debit: -1, credit: -1, reference: -1 };
  for (let i = 0; i < rows.length && hi < 0; i++) {
    const c = { date: find(rows[i]!, ALIASES.date), description: find(rows[i]!, ALIASES.description), debit: find(rows[i]!, ALIASES.debit), credit: find(rows[i]!, ALIASES.credit), reference: find(rows[i]!, ALIASES.reference) };
    if (c.date >= 0 && (c.debit >= 0 || c.credit >= 0)) { hi = i; col = c; }
  }
  if (hi < 0) return { txns: [], errors: ["Could not find the header row. The file needs Date and Debit/Withdrawal (and/or Credit/Deposit) columns."] };

  const txns: StatementTxn[] = [];
  const errors: string[] = [];
  for (let i = hi + 1; i < rows.length; i++) {
    const r = rows[i]!;
    if (r.every((x) => !x.trim())) continue;
    const date = parseBankDate(r[col.date] ?? "");
    if (!date) { if ((r[col.date] ?? "").trim()) errors.push(`Row ${i + 1}: unreadable date "${r[col.date]}".`); continue; }
    const get = (k: number) => (k >= 0 ? (r[k] ?? "").trim() : "");
    txns.push({ date, description: get(col.description), reference: get(col.reference), debitPaise: parseAmountPaise(get(col.debit)), creditPaise: parseAmountPaise(get(col.credit)) });
  }
  return { txns, errors };
}

export interface PaymentCandidate {
  id: string;
  cashPaise: number;
  paidAt: Date;
  reference: string | null;
}
export interface TxnMatch {
  paymentId: string | null;
  how: "REFERENCE" | "AMOUNT_DATE" | null;
}

const alnum = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const DAY = 86400_000;
const WINDOW_DAYS = 7;

/**
 * Match debits to payments (cash actually sent). A UTR found in the narration
 * wins; otherwise a UNIQUE same-amount payment within a week. Anything unclear
 * is left for HR — a wrong automatic link is worse than none.
 */
export function matchTransactions(txns: StatementTxn[], payments: PaymentCandidate[]): TxnMatch[] {
  const used = new Set<string>();
  return txns.map((t): TxnMatch => {
    if (t.debitPaise <= 0) return { paymentId: null, how: null };
    const same = payments.filter((p) => !used.has(p.id) && p.cashPaise === t.debitPaise);
    const hay = alnum(`${t.description} ${t.reference}`);
    const byRef = same.find((p) => p.reference && alnum(p.reference).length >= 6 && hay.includes(alnum(p.reference)));
    if (byRef) { used.add(byRef.id); return { paymentId: byRef.id, how: "REFERENCE" }; }
    const when = new Date(`${t.date}T12:00:00+05:30`).getTime();
    const near = same.filter((p) => Math.abs(p.paidAt.getTime() - when) <= WINDOW_DAYS * DAY);
    if (near.length === 1) { used.add(near[0]!.id); return { paymentId: near[0]!.id, how: "AMOUNT_DATE" }; }
    return { paymentId: null, how: null };
  });
}
