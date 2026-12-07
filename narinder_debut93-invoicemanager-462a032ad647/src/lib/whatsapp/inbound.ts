/**
 * Pure parsing of a Meta Cloud API webhook payload into the invoice-bearing
 * messages we care about. No I/O, so it's fully unit-testable.
 */

export interface ParsedMessage {
  from: string; // sender phone (E.164, no +)
  messageId: string;
  senderName?: string;
  media?: { id: string; kind: "image" | "document"; mime?: string; filename?: string };
  text?: string;
}

interface WebhookBody {
  entry?: Array<{
    changes?: Array<{
      value?: {
        contacts?: Array<{ profile?: { name?: string }; wa_id?: string }>;
        messages?: Array<Record<string, unknown>>;
      };
    }>;
  }>;
}

export function parseInbound(body: unknown): ParsedMessage[] {
  const out: ParsedMessage[] = [];
  const b = body as WebhookBody;
  for (const entry of b.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value;
      if (!value?.messages) continue;
      const senderName = value.contacts?.[0]?.profile?.name;

      for (const m of value.messages) {
        const from = String(m.from ?? "");
        const messageId = String(m.id ?? "");
        const type = String(m.type ?? "");
        const msg: ParsedMessage = { from, messageId, senderName };

        if (type === "image" && m.image) {
          const img = m.image as { id: string; mime_type?: string };
          msg.media = { id: img.id, kind: "image", mime: img.mime_type };
        } else if (type === "document" && m.document) {
          const doc = m.document as { id: string; mime_type?: string; filename?: string };
          msg.media = { id: doc.id, kind: "document", mime: doc.mime_type, filename: doc.filename };
        } else if (type === "text" && m.text) {
          msg.text = (m.text as { body?: string }).body;
        }
        out.push(msg);
      }
    }
  }
  return out;
}

/** Is this a media message that should become an invoice submission? */
export function isInvoiceMessage(m: ParsedMessage): boolean {
  if (!m.media) return false;
  if (m.media.kind === "image") return true;
  return m.media.mime === "application/pdf";
}
