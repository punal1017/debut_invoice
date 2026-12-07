/**
 * Rules for approving and paying an invoice in parts. Pure — no I/O, no
 * database — so it is unit-tested exhaustively and the SAME functions run on
 * the server and in the browser's live preview.
 *
 * All amounts are integer paise, measured as INVOICE VALUE (taxable + GST).
 */

/** Invoice value = what the invoice totals to: net payable + TDS. */
export function invoiceValuePaise(a: { netPayablePaise: number; tdsAmountPaise: number }): number {
  return a.netPayablePaise + a.tdsAmountPaise;
}

export function balances(p: { invoiceValuePaise: number; approvedPaise: number; paidGrossPaise: number }) {
  return {
    /** Still to approve: invoice value not yet approved. */
    toApprovePaise: p.invoiceValuePaise - p.approvedPaise,
    /** Approved but not yet paid. */
    approvedUnpaidPaise: p.approvedPaise - p.paidGrossPaise,
  };
}

export interface TdsSplitInput {
  /** The invoice's full TDS, assessed once on the taxable value. */
  totalTdsPaise: number;
  invoiceValuePaise: number;
  /** Invoice value already settled by earlier payments. */
  paidGrossSoFarPaise: number;
  /** TDS already deducted by earlier payments. */
  paidTdsSoFarPaise: number;
  /** Invoice value this payment settles. */
  grossPaise: number;
}

/**
 * TDS to deduct from one payment — rule A: each payment carries its
 * proportional share of the invoice's TDS. The payment that settles the
 * invoice takes whatever remains, so the shares always add up to exactly the
 * total. This is the ONE place to change if the CA prefers deducting it all
 * upfront.
 */
export function tdsForPayment(p: TdsSplitInput): number {
  const remainingTds = Math.max(p.totalTdsPaise - p.paidTdsSoFarPaise, 0);
  if (p.totalTdsPaise <= 0 || p.invoiceValuePaise <= 0) return 0;

  const settlesInvoice = p.paidGrossSoFarPaise + p.grossPaise >= p.invoiceValuePaise;
  if (settlesInvoice) return remainingTds;

  // Round-half-up of total × gross ÷ value, in big integers: the product can
  // pass 2^53 on large invoices, where ordinary floating point would drift.
  const num = BigInt(p.totalTdsPaise) * BigInt(p.grossPaise);
  const den = BigInt(p.invoiceValuePaise);
  const share = Number((num * 2n + den) / (2n * den));

  return Math.min(Math.max(share, 0), remainingTds, p.grossPaise);
}

export function paymentSplit(p: TdsSplitInput) {
  const tdsPaise = tdsForPayment(p);
  return { grossPaise: p.grossPaise, tdsPaise, cashPaise: p.grossPaise - tdsPaise };
}

function checkAmount(amountPaise: number): string | null {
  if (!Number.isInteger(amountPaise)) return "Enter a valid amount.";
  if (amountPaise <= 0) return "Enter an amount greater than zero.";
  return null;
}

/** Error message, or null when the approval amount is acceptable. */
export function validateApprovalAmount(amountPaise: number, toApprovePaise: number): string | null {
  const bad = checkAmount(amountPaise);
  if (bad) return bad;
  if (toApprovePaise <= 0) return "There is nothing left to approve on this invoice.";
  if (amountPaise > toApprovePaise) return "That is more than the amount still to approve.";
  return null;
}

/** Error message, or null when HR may pay this much now. */
export function validatePaymentAmount(grossPaise: number, approvedUnpaidPaise: number): string | null {
  const bad = checkAmount(grossPaise);
  if (bad) return bad;
  if (grossPaise > approvedUnpaidPaise) return "That is more than has been approved and not yet paid.";
  return null;
}

export type PaymentOutcomeStatus = "PAID" | "PARTLY_PAID" | "READY_TO_PAY";

/** The invoice's status once a payment has been recorded. */
export function statusAfterPayment(p: {
  invoiceValuePaise: number;
  approvedPaise: number;
  paidGrossPaise: number;
}): PaymentOutcomeStatus {
  if (p.paidGrossPaise >= p.invoiceValuePaise) return "PAID";
  if (p.paidGrossPaise >= p.approvedPaise) return "PARTLY_PAID";
  return "READY_TO_PAY";
}

/** Rejecting a request: if something was already approved, the invoice is
 * closed (no more will be paid); otherwise it is simply rejected, as before. */
export function rejectOutcome(approvedPaise: number): "REJECTED" | "CLOSED" {
  return approvedPaise > 0 ? "CLOSED" : "REJECTED";
}

/** Everything the screens need to know about an invoice's money, from its
 * assessment, approvals and payments. One place, so every page agrees. */
export function summarizeInvoice(s: {
  tds: { netPayablePaise: number; tdsAmountPaise: number } | null;
  approvals: { amountPaise: number }[];
  payments: { grossPaise: number; tdsPaise: number; cashPaise: number }[];
}) {
  const sum = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((a, x) => a + f(x), 0);
  const valuePaise = s.tds ? invoiceValuePaise(s.tds) : 0;
  const approvedPaise = sum(s.approvals, (a) => a.amountPaise);
  const paidGrossPaise = sum(s.payments, (p) => p.grossPaise);
  return {
    valuePaise,
    totalTdsPaise: s.tds?.tdsAmountPaise ?? 0,
    approvedPaise,
    paidGrossPaise,
    paidTdsPaise: sum(s.payments, (p) => p.tdsPaise),
    paidCashPaise: sum(s.payments, (p) => p.cashPaise),
    ...balances({ invoiceValuePaise: valuePaise, approvedPaise, paidGrossPaise }),
  };
}
