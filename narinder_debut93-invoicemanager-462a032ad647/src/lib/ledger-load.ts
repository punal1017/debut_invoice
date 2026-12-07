import { prisma } from "./db";
import { invoiceValuePaise } from "./payments/rules";
import { invoiceDateOf, type LedgerInvoice } from "./ledger";

/**
 * Confirmed vendor invoices for the ledger and reviews. Invoices still with HR
 * for review, or rejected outright, are not a liability and are left out.
 */
export async function loadLedgerInvoices(filter: { vendorId?: string; categoryId?: string } = {}): Promise<LedgerInvoice[]> {
  const subs = await prisma.submission.findMany({
    where: {
      type: "VENDOR_INVOICE",
      tds: { isNot: null },
      status: { notIn: ["PENDING_HR_REVIEW", "REJECTED", "EXTRACTING"] },
      ...(filter.vendorId ? { vendorId: filter.vendorId } : {}),
      ...(filter.categoryId ? { categoryId: filter.categoryId } : {}),
    },
    include: { extracted: true, tds: true, vendor: true, category: true, approvals: true, payments: { orderBy: { paidAt: "asc" } } },
  });
  return subs.map((s) => ({
    id: s.id,
    reference: s.reference,
    invoiceNumber: s.extracted?.invoiceNumber ?? null,
    vendorKey: s.vendorId ?? `name:${s.extracted?.vendorName ?? "unknown"}`,
    vendorName: s.vendor?.name ?? s.extracted?.vendorName ?? "Unknown vendor",
    categoryName: s.category?.name ?? "Uncategorised",
    invoiceDate: invoiceDateOf(s.extracted?.invoiceDate, s.createdAt),
    valuePaise: s.tds ? invoiceValuePaise(s.tds) : 0,
    approvedPaise: s.approvals.reduce((a, x) => a + x.amountPaise, 0),
    status: s.status,
    closedAt: s.closedAt,
    payments: s.payments.map((p) => ({ id: p.id, paidAt: p.paidAt, grossPaise: p.grossPaise, tdsPaise: p.tdsPaise, cashPaise: p.cashPaise, method: p.method, reference: p.reference })),
  }));
}
