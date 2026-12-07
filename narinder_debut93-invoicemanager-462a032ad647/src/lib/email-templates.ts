import { formatINR } from "@/lib/money";

/** Escape text before putting it in HTML. Vendor names etc. come from AI-read
 * invoice text, so they are untrusted. */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function approvalEmailHtml(baseUrl: string, token: string, summary: string): string {
  const link = `${baseUrl}/approve/${token}`;
  return `
    <p>An invoice is awaiting your approval.</p>
    <p>${escapeHtml(summary)}</p>
    <p><a href="${link}">Review &amp; approve</a></p>
    <p style="color:#888">This link is single-use and expires in 24 hours.</p>`;
}

export interface PaidEmailInput {
  vendor: string;
  reference?: string | null;
  /** Cash actually sent. */
  cashPaise: number;
  /** Invoice value this payment settled. */
  grossPaise: number;
  tdsPaise: number;
  method?: string | null;
  paymentRef?: string | null;
  paidOn: Date;
  /** True when this payment completed the invoice. */
  fullyPaid: boolean;
  /** Approved but not yet paid, after this payment. */
  approvedUnpaidPaise: number;
  /** Still awaiting approval, after this payment. */
  toApprovePaise: number;
}

/** Sent to the person who uploaded an invoice each time a payment is made on it. */
export function paidEmail(p: PaidEmailInput): { subject: string; html: string } {
  const date = p.paidOn.toLocaleDateString("en-GB", {
    day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata",
  });
  const row = (label: string, value?: string | null) =>
    value ? `<tr><td style="padding:4px 16px 4px 0;color:#666">${label}</td><td><strong>${escapeHtml(value)}</strong></td></tr>` : "";

  const ref = p.reference ?? "";
  const subject = p.fullyPaid
    ? ref ? `Invoice ${ref} has been paid in full` : "Your invoice has been paid in full"
    : ref ? `Part payment made on invoice ${ref}` : "A part payment was made on your invoice";

  const outstanding = p.fullyPaid
    ? ""
    : row("Approved, still to pay", p.approvedUnpaidPaise > 0 ? formatINR(p.approvedUnpaidPaise) : null) +
      row("Awaiting approval", p.toApprovePaise > 0 ? formatINR(p.toApprovePaise) : null);

  const html = `
    <p>${p.fullyPaid ? "The invoice you uploaded has now been paid in full." : "A part payment has been made on the invoice you uploaded."}</p>
    <table>
      ${row("Vendor", p.vendor)}
      ${row("Invoice", p.reference)}
      ${row("Amount sent", formatINR(p.cashPaise))}
      ${row("Invoice value settled", formatINR(p.grossPaise))}
      ${row("TDS deducted", p.tdsPaise > 0 ? formatINR(p.tdsPaise) : null)}
      ${row("Method", p.method)}
      ${row("Reference", p.paymentRef)}
      ${row("Paid on", date)}
      ${outstanding}
    </table>`;
  return { subject, html };
}
