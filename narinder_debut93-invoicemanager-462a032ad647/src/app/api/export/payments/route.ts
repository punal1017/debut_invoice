import { apiUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fromPaise } from "@/lib/money";
import { toCsv, csvResponse } from "@/lib/csv";
import { invoiceValuePaise } from "@/lib/payments/rules";
import { getSetting } from "@/lib/settings";
import { FILE_PATTERN_KEY, DEFAULT_FILE_PATTERN, invoiceFileBase } from "@/lib/filename";
import { invoiceDateOf } from "@/lib/ledger";

/**
 * Payments made: ONE ROW PER PAYMENT, for the CA. "BalanceAfter" is the
 * invoice value still unpaid once this payment is counted.
 */
export async function GET() {
  if (!(await apiUser(["HR", "ADMIN"]))) return new Response("Unauthorized", { status: 401 });

  const payments = await prisma.payment.findMany({
    orderBy: [{ paidAt: "asc" }, { createdAt: "asc" }],
    include: {
      recordedBy: true,
      submission: { include: { extracted: true, tds: true, vendor: true, category: true, reimburse: true } },
    },
  });

  const pattern = await getSetting(FILE_PATTERN_KEY, DEFAULT_FILE_PATTERN);
  // Latest payment date per invoice (what the file name carries).
  const lastPaid = new Map<string, Date>();
  for (const p of payments) lastPaid.set(p.submissionId, p.paidAt);
  // Running total settled per invoice, in payment order.
  const settled = new Map<string, number>();
  const body = toCsv(
    ["PaidOn", "Reference", "InvoiceNumber", "Category", "Vendor", "PAN", "InvoiceValue", "ValueSettled", "TDS", "CashSent", "BalanceAfter", "Method", "UTR", "RecordedBy", "FileName"],
    payments.map((p) => {
      const sub = p.submission;
      const value = sub.tds ? invoiceValuePaise(sub.tds) : 0;
      const soFar = (settled.get(sub.id) ?? 0) + p.grossPaise;
      settled.set(sub.id, soFar);
      return [
        p.paidAt.toISOString().slice(0, 10),
        sub.reference ?? "",
        sub.extracted?.invoiceNumber ?? "",
        sub.category?.name ?? "",
        sub.vendor?.name ?? sub.extracted?.vendorName ?? sub.reimburse?.payeeName ?? "",
        sub.extracted?.vendorPan ?? "",
        fromPaise(value),
        fromPaise(p.grossPaise),
        fromPaise(p.tdsPaise),
        fromPaise(p.cashPaise),
        fromPaise(Math.max(value - soFar, 0)),
        p.method ?? "",
        p.reference ?? "",
        p.recordedBy?.name ?? "",
        invoiceFileBase(pattern, { vendor: sub.vendor?.name ?? sub.extracted?.vendorName ?? null, invoiceNumber: sub.extracted?.invoiceNumber ?? null, billDate: invoiceDateOf(sub.extracted?.invoiceDate, sub.createdAt), payDate: lastPaid.get(sub.id) ?? null }),
      ];
    }),
  );
  return csvResponse("payments.csv", body);
}
