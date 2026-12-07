import { parseInbound, isInvoiceMessage } from "@/lib/whatsapp/inbound";
import { ingestWhatsAppMessage } from "@/lib/whatsapp/ingest";
import { whatsAppClient, whatsAppConfigured } from "@/lib/whatsapp/client";
import { verifySignature } from "@/lib/whatsapp/signature";

export const dynamic = "force-dynamic";

/** Meta webhook verification handshake. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");
  if (mode === "subscribe" && token && token === process.env.WHATSAPP_VERIFY_TOKEN) {
    return new Response(challenge ?? "", { status: 200 });
  }
  return new Response("Forbidden", { status: 403 });
}

export async function POST(req: Request) {
  const raw = await req.text();
  if (!verifySignature(raw, req.headers.get("x-hub-signature-256"), process.env.WHATSAPP_APP_SECRET)) {
    return new Response("Bad signature", { status: 401 });
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }

  const messages = parseInbound(body).filter(isInvoiceMessage);
  const client = whatsAppClient();

  // Process each invoice message; ack the sender when possible. Always
  // return 200 quickly so Meta doesn't retry duplicates.
  for (const msg of messages) {
    try {
      await ingestWhatsAppMessage(msg, client);
      if (whatsAppConfigured()) {
        await client.sendText(msg.from, "✅ Invoice received — HR will review and route it for approval.");
      }
    } catch (err) {
      console.error("WhatsApp ingest failed:", (err as Error).message);
    }
  }

  return new Response("ok", { status: 200 });
}
