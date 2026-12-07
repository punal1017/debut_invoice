import { prisma } from "@/lib/db";
import { saveUpload } from "@/lib/storage";
import { processSubmission } from "@/lib/processing";
import { transition } from "@/lib/audit";
import type { ParsedMessage } from "@/lib/whatsapp/inbound";
import type { WhatsAppClient } from "@/lib/whatsapp/client";

/** Resolve the submitter for a WhatsApp sender. Known phone -> that user.
 * Unknown -> a shared "WhatsApp Intake" system user, and the caller flags
 * the submission for HR to attribute (policy: accept but hold for HR). */
async function resolveSender(phone: string): Promise<{ userId: string; known: boolean }> {
  const known = await prisma.user.findFirst({ where: { phone } });
  if (known) return { userId: known.id, known: true };

  const system = await prisma.user.upsert({
    where: { email: "whatsapp-intake@debutinfotech.com" },
    update: {},
    create: { email: "whatsapp-intake@debutinfotech.com", name: "WhatsApp Intake", role: "SUBMITTER" },
  });
  return { userId: system.id, known: false };
}

/**
 * Ingest one parsed invoice message. The submission row is created FIRST so
 * an invoice is never lost even if the media download fails — a download
 * failure just parks the record in HR review with a note (same principle as
 * a failed extraction). `client` is injected for testability.
 */
export async function ingestWhatsAppMessage(
  msg: ParsedMessage,
  client: WhatsAppClient,
): Promise<string> {
  if (!msg.media) throw new Error("Message has no media to ingest");

  const { userId, known } = await resolveSender(msg.from);
  const who = known
    ? `known sender ${msg.from}`
    : `UNKNOWN sender ${msg.from} (${msg.senderName ?? "no name"}) — HR to attribute`;

  // Record the submission up front (no file yet).
  const submission = await prisma.submission.create({
    data: {
      type: "VENDOR_INVOICE",
      status: "DRAFT",
      submitterId: userId,
      filePath: "",
      fileMime: msg.media.mime ?? "application/octet-stream",
      sourceChannel: "WHATSAPP",
      sourceRef: msg.from,
    },
  });
  await transition(submission.id, "EXTRACTING", { note: `Received via WhatsApp from ${who}.` });

  // Try to download + store the media. If it fails, keep the record and
  // send it to HR review flagged, rather than dropping the invoice.
  try {
    const { buffer, mime } = await client.downloadMedia(msg.media.id);
    const filePath = await saveUpload(buffer, mime || msg.media.mime || "application/octet-stream");
    await prisma.submission.update({
      where: { id: submission.id },
      data: { filePath, fileMime: mime || msg.media.mime || "application/octet-stream" },
    });
  } catch (err) {
    await transition(submission.id, "PENDING_HR_REVIEW", {
      note: `WhatsApp media download failed (${(err as Error).message}). Ask the sender to resend, or enter manually.`,
    });
    return submission.id;
  }

  await processSubmission(submission.id);
  return submission.id;
}
