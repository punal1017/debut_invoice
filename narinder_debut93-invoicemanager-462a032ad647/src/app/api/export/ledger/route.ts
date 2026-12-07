import { NextRequest } from "next/server";
import { apiUser } from "@/lib/auth";
import { fromPaise } from "@/lib/money";
import { toCsv, csvResponse } from "@/lib/csv";
import { buildLedger, parseDay } from "@/lib/ledger";
import { loadLedgerInvoices } from "@/lib/ledger-load";

/** Vendor ledger as CSV, for the CA. Same filters as the Ledger page. */
export async function GET(req: NextRequest) {
  if (!(await apiUser(["HR", "ADMIN"]))) return new Response("Unauthorized", { status: 401 });
  const q = req.nextUrl.searchParams;
  const invoices = await loadLedgerInvoices({ vendorId: q.get("vendor") || undefined });
  const { entries } = buildLedger(invoices, { from: parseDay(q.get("from")), to: parseDay(q.get("to"), true) });
  const day = (d: Date) => new Date(d.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
  const body = toCsv(
    ["Date", "Vendor", "Reference", "InvoiceNumber", "Entry", "Narration", "Invoiced", "Settled", "TDS", "CashSent", "Balance"],
    entries.map((e) => [day(e.date), e.vendorName, e.reference ?? "", e.invoiceNumber ?? "", e.kind, e.narration, fromPaise(e.invoicedPaise), fromPaise(e.settledPaise), fromPaise(e.tdsPaise), fromPaise(e.cashPaise), fromPaise(e.balancePaise)]),
  );
  return csvResponse("ledger.csv", body);
}
