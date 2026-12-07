import nodemailer from "nodemailer";

/** Sends mail via SMTP when configured; otherwise logs to console so the
 * app is fully usable in dev without an SMTP server. */
function transport() {
  if (!process.env.SMTP_HOST) return null;
  const port = Number(process.env.SMTP_PORT ?? 587);
  // Port 465 = implicit SSL (GoDaddy legacy); 587/others = STARTTLS.
  const secure = process.env.SMTP_SECURE
    ? process.env.SMTP_SECURE === "true"
    : port === 465;
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure,
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
      : undefined,
  });
}

export async function sendMail(to: string, subject: string, html: string): Promise<void> {
  const t = transport();
  const from = process.env.SMTP_FROM ?? "HR Invoices <no-reply@example.com>";
  if (!t) {
    console.log(`\n[email:dev] To: ${to}\nSubject: ${subject}\n${html}\n`);
    return;
  }
  await t.sendMail({ from, to, subject, html });
}

export { approvalEmailHtml as approvalEmail } from "@/lib/email-templates";
