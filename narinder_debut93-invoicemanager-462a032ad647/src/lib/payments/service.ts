/**
 * Approving and paying invoices in parts. Every operation runs in ONE
 * transaction that first locks the invoice row (SELECT … FOR UPDATE), then
 * re-reads the approvals and payments and re-checks the limits. So two people
 * acting on the same invoice at the same moment are serialised: the second
 * sees the first one's records and is refused if it would go over.
 */
import { prisma } from "@/lib/db";
import { transitionWith, type Db } from "@/lib/audit";
import { formatINR } from "@/lib/money";
import {
  paymentSplit,
  rejectOutcome,
  statusAfterPayment,
  summarizeInvoice,
  validateApprovalAmount,
  validatePaymentAmount,
} from "@/lib/payments/rules";

/** A problem the user can fix (shown to them), as opposed to a bug. */
export class PaymentError extends Error {}

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
const PAYMENT_TRANSACTION_OPTIONS = { timeout: 15_000 };

async function lockAndLoad(tx: Tx, submissionId: string) {
  await tx.$queryRaw`SELECT id FROM "Submission" WHERE id = ${submissionId} FOR UPDATE`;
  const sub = await tx.submission.findUniqueOrThrow({
    where: { id: submissionId },
    include: { tds: true, approvals: true, payments: true },
  });
  if (!sub.tds) throw new PaymentError("This invoice has not been confirmed by HR yet.");
  return { sub, ...summarizeInvoice(sub) };
}

export type ApprovalVia = "PORTAL" | "LINK" | "AUTO";

/** Approve an amount (up to what is still unapproved). Moves the invoice to
 * Ready to pay. */
export async function recordApproval(i: {
  submissionId: string;
  amountPaise: number;
  approverId: string | null;
  via: ApprovalVia;
  note?: string;
}) {
  return prisma.$transaction(async (tx) => {
    const c = await lockAndLoad(tx, i.submissionId);
    if (c.sub.status !== "PENDING_APPROVAL") throw new PaymentError("This invoice is not waiting for approval.");
    const problem = validateApprovalAmount(i.amountPaise, c.toApprovePaise);
    if (problem) throw new PaymentError(problem);

    await tx.approval.create({
      data: { submissionId: i.submissionId, approverId: i.approverId, amountPaise: i.amountPaise, via: i.via, note: i.note },
    });

    const actorId = i.approverId ?? undefined;
    const of = i.amountPaise === c.valuePaise ? "" : ` of ${formatINR(c.valuePaise)}`;
    await transitionWith(tx, i.submissionId, "APPROVED", {
      actorId,
      note: i.note ?? `Approved ${formatINR(i.amountPaise)}${of} (${i.via.toLowerCase()}).`,
    });
    await transitionWith(tx, i.submissionId, "READY_TO_PAY", { note: "Marked ready to pay." });
    return { approvedPaise: c.approvedPaise + i.amountPaise, valuePaise: c.valuePaise };
  }, PAYMENT_TRANSACTION_OPTIONS);
}

/** Decline the request. Nothing approved before → Rejected (as always);
 * something already approved → Closed (no more will be paid). */
export async function rejectBalance(i: { submissionId: string; approverId: string | null; note?: string }) {
  return prisma.$transaction(async (tx) => {
    const c = await lockAndLoad(tx, i.submissionId);
    if (c.sub.status !== "PENDING_APPROVAL") throw new PaymentError("This invoice is not waiting for approval.");

    const outcome = rejectOutcome(c.approvedPaise);
    if (outcome === "CLOSED") {
      await tx.submission.update({
        where: { id: i.submissionId },
        data: { closedAt: new Date(), closedById: i.approverId, closedReason: i.note ?? "Balance declined by the approver." },
      });
    }
    await transitionWith(tx, i.submissionId, outcome, {
      actorId: i.approverId ?? undefined,
      note: outcome === "CLOSED" ? `Balance of ${formatINR(c.toApprovePaise)} declined — invoice closed.` : "Rejected.",
    });
    return outcome;
  }, PAYMENT_TRANSACTION_OPTIONS);
}

/** Record a payment of `grossPaise` of invoice value. TDS is split off per
 * rule A. Moves the invoice to Paid / Partly paid / stays Ready to pay. */
export async function recordPayment(i: {
  submissionId: string;
  grossPaise: number;
  method: string | null;
  reference: string | null;
  recordedById: string;
}) {
  return prisma.$transaction(async (tx) => {
    const c = await lockAndLoad(tx, i.submissionId);
    if (c.sub.status !== "READY_TO_PAY") throw new PaymentError("This invoice is not ready to pay.");
    const problem = validatePaymentAmount(i.grossPaise, c.approvedUnpaidPaise);
    if (problem) throw new PaymentError(problem);

    const split = paymentSplit({
      totalTdsPaise: c.totalTdsPaise,
      invoiceValuePaise: c.valuePaise,
      paidGrossSoFarPaise: c.paidGrossPaise,
      paidTdsSoFarPaise: c.paidTdsPaise,
      grossPaise: i.grossPaise,
    });
    const payment = await tx.payment.create({
      data: {
        submissionId: i.submissionId,
        grossPaise: split.grossPaise,
        tdsPaise: split.tdsPaise,
        cashPaise: split.cashPaise,
        method: i.method,
        reference: i.reference,
        paidAt: new Date(),
        recordedById: i.recordedById,
      },
    });

    const paidAfter = c.paidGrossPaise + i.grossPaise;
    const status = statusAfterPayment({
      invoiceValuePaise: c.valuePaise,
      approvedPaise: c.approvedPaise,
      paidGrossPaise: paidAfter,
    });
    const note =
      `Paid ${formatINR(split.cashPaise)} (${formatINR(split.grossPaise)} of invoice value, ` +
      `TDS ${formatINR(split.tdsPaise)})${i.method ? ` by ${i.method}` : ""}${i.reference ? ` ref ${i.reference}` : ""}.`;

    if (status === "READY_TO_PAY") {
      // Still approved money to pay: no status change, but keep the trail.
      await tx.auditLog.create({ data: { submissionId: i.submissionId, actorId: i.recordedById, note } });
    } else {
      await transitionWith(tx, i.submissionId, status, { actorId: i.recordedById, note });
    }

    return {
      payment,
      status,
      paidGrossPaise: paidAfter,
      valuePaise: c.valuePaise,
      approvedUnpaidPaise: c.approvedPaise - paidAfter,
      toApprovePaise: c.valuePaise - c.approvedPaise,
    };
  }, PAYMENT_TRANSACTION_OPTIONS);
}

/** HR asks the approver to approve (more of) the balance. */
export async function requestBalanceApproval(i: { submissionId: string; actorId: string }) {
  return prisma.$transaction(async (tx) => {
    const c = await lockAndLoad(tx, i.submissionId);
    if (c.sub.status !== "PARTLY_PAID") throw new PaymentError("Only a partly paid invoice can be sent for more approval.");
    if (c.toApprovePaise <= 0) throw new PaymentError("There is nothing left to approve on this invoice.");
    await transitionWith(tx, i.submissionId, "PENDING_APPROVAL", {
      actorId: i.actorId,
      note: `Approval requested for the balance of ${formatINR(c.toApprovePaise)}.`,
    });
    return { toApprovePaise: c.toApprovePaise, valuePaise: c.valuePaise, approvedPaise: c.approvedPaise, paidGrossPaise: c.paidGrossPaise };
  }, PAYMENT_TRANSACTION_OPTIONS);
}

/** Stop an invoice short on purpose; the unpaid balance will not be paid. */
export async function closeShort(i: { submissionId: string; actorId: string; reason: string }) {
  const reason = i.reason.trim();
  if (reason.length < 3) throw new PaymentError("Please give a reason for closing the invoice short.");
  return prisma.$transaction(async (tx) => {
    const c = await lockAndLoad(tx, i.submissionId);
    if (c.sub.status !== "PARTLY_PAID") throw new PaymentError("Only a partly paid invoice can be closed short.");
    await tx.submission.update({
      where: { id: i.submissionId },
      data: { closedAt: new Date(), closedById: i.actorId, closedReason: reason },
    });
    await transitionWith(tx, i.submissionId, "CLOSED", {
      actorId: i.actorId,
      note: `Closed short with ${formatINR(c.valuePaise - c.paidGrossPaise)} unpaid: ${reason}`,
    });
  }, PAYMENT_TRANSACTION_OPTIONS);
}

export type { Db };
