// Bring invoices that predate itemised approvals/payments into the new model.
// Idempotent: only creates what is missing, so it is safe on every start.
//   - approved / ready / paid invoices get ONE approval for the full invoice value
//   - paid invoices get ONE payment, using the ASSESSED tds (so an invoice paid
//     before the GST fix is not carried forward with the wrong cash figure)
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
try {
  const subs = await prisma.submission.findMany({
    where: { status: { in: ["APPROVED", "READY_TO_PAY", "PAID"] } },
    include: { tds: true, approvals: { select: { id: true } }, payments: { select: { id: true } } },
  });

  let approvals = 0, payments = 0;
  for (const s of subs) {
    if (!s.tds) continue;
    const value = s.tds.netPayablePaise + s.tds.tdsAmountPaise;

    if (s.approvals.length === 0) {
      await prisma.approval.create({
        data: {
          submissionId: s.id, approverId: null, amountPaise: value, via: "MIGRATED",
          note: "Recorded before approvals were itemised.", createdAt: s.updatedAt,
        },
      });
      approvals++;
    }
    if (s.status === "PAID" && s.payments.length === 0) {
      const tds = s.tds.tdsAmountPaise;
      await prisma.payment.create({
        data: {
          submissionId: s.id, grossPaise: value, tdsPaise: tds, cashPaise: value - tds,
          method: s.paymentMethod, reference: s.paymentRef, paidAt: s.paidAt ?? s.updatedAt, migrated: true,
        },
      });
      payments++;
    }
  }
  console.log(`Backfill: ${approvals} approval(s) and ${payments} payment(s) created (${subs.length} invoice(s) checked).`);
} finally {
  await prisma.$disconnect();
}
