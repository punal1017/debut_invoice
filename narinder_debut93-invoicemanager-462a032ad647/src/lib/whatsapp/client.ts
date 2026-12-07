/**
 * WhatsApp client behind a small interface so the provider (Meta Cloud API,
 * Twilio, a BSP) can be swapped without touching callers. The Meta Cloud
 * API implementation uses the Graph API over fetch.
 */

export interface InboundMedia {
  buffer: Buffer;
  mime: string;
}

export interface WhatsAppClient {
  /** Send a plain text message (valid inside a 24h customer service window). */
  sendText(toPhone: string, body: string): Promise<void>;
  /** Download a media object the webhook referenced, by its media id. */
  downloadMedia(mediaId: string): Promise<InboundMedia>;
}

const GRAPH = "https://graph.facebook.com/v21.0";

export class MetaWhatsAppClient implements WhatsAppClient {
  constructor(
    private token = process.env.WHATSAPP_TOKEN ?? "",
    private phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID ?? "",
  ) {}

  async sendText(toPhone: string, body: string): Promise<void> {
    const res = await fetch(`${GRAPH}/${this.phoneNumberId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: toPhone,
        type: "text",
        text: { body },
      }),
    });
    if (!res.ok) throw new Error(`WhatsApp sendText failed: ${res.status} ${await res.text()}`);
  }

  async downloadMedia(mediaId: string): Promise<InboundMedia> {
    // Two steps: resolve the media id to a URL, then fetch the bytes.
    const metaRes = await fetch(`${GRAPH}/${mediaId}`, {
      headers: { Authorization: `Bearer ${this.token}` },
    });
    if (!metaRes.ok) throw new Error(`WhatsApp media lookup failed: ${metaRes.status}`);
    const meta = (await metaRes.json()) as { url: string; mime_type: string };

    const binRes = await fetch(meta.url, { headers: { Authorization: `Bearer ${this.token}` } });
    if (!binRes.ok) throw new Error(`WhatsApp media download failed: ${binRes.status}`);
    const buffer = Buffer.from(await binRes.arrayBuffer());
    return { buffer, mime: meta.mime_type };
  }
}

/** Best-effort singleton; only used when WhatsApp env is configured. */
export function whatsAppClient(): WhatsAppClient {
  return new MetaWhatsAppClient();
}

export function whatsAppConfigured(): boolean {
  return !!process.env.WHATSAPP_TOKEN && !!process.env.WHATSAPP_PHONE_NUMBER_ID;
}
