import { prisma } from "@/lib/db";
import { sendMail } from "@/lib/email";
import { paidEmail, escapeHtml } from "@/lib/email-templates";
import { summarizeInvoice } from "@/lib/payments/rules";

const baseUrl = () => process.env.APP_BASE_URL ?? "http://localhost:3000";

/** Email every HR/Admin that a new submission needs review. The in-app
 * HR queue is the real safety net; this is just a nudge. */
export async function notifyHrNewUpload(submissionId: string, summary: string): Promise<void> {
  const hr = await prisma.user.findMany({ where: { role: { in: ["HR", "ADMIN"] } } });
  const link = `${baseUrl()}/review/${submissionId}`;
  await Promise.all(
    hr.map((u) =>
      sendMail(
        u.email,
        "New invoice to review",
        `<p>A new submission needs HR review.</p><p>${escapeHtml(summary)}</p><p><a href="${link}">Open review</a></p>`,
      ),
    ),
  );
}

const INTAKE_EMAIL = "whatsapp-intake@debutinfotech.com";

/**
 * Tell the person who uploaded an invoice that a payment has been made on it
 * (a part payment or the final one). Skipped when the uploader is the one
 * recording it (no point mailing yourself) and for WhatsApp uploads from
 * unknown senders (the shared intake account has no real inbox). Never
 * throws: the payment is already recorded.
 */
export async function notifyUploaderPaid(submissionId: string, actorId: string, paymentId: string): Promise<void> {
  try {
    const sub = await prisma.submission.findUnique({
      where: { id: submissionId },
      include: { submitter: true, vendor: true, extracted: true, tds: true, reimburse: true, approvals: true, payments: true },
    });
    const payment = sub?.payments.find((p) => p.id === paymentId);
    if (!sub || !payment) return;
    if (sub.submitterId === actorId || sub.submitter.email === INTAKE_EMAIL) return;

    const s = summarizeInvoice(sub);
    const { subject, html } = paidEmail({
      vendor: sub.vendor?.name ?? sub.extracted?.vendorName ?? sub.reimburse?.payeeName ?? "—",
      reference: sub.reference,
      cashPaise: payment.cashPaise,
      grossPaise: payment.grossPaise,
      tdsPaise: payment.tdsPaise,
      method: payment.method,
      paymentRef: payment.reference,
      paidOn: payment.paidAt,
      fullyPaid: s.paidGrossPaise >= s.valuePaise,
      approvedUnpaidPaise: s.approvedUnpaidPaise,
      toApprovePaise: s.toApprovePaise,
    });
    await sendMail(sub.submitter.email, subject, html);
  } catch (err) {
    console.error("Paid-notification email failed:", (err as Error).message);
  }
}
