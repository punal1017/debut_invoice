import { whatsAppConfigured } from "@/lib/whatsapp/client";

export const dynamic = "force-dynamic";

/** Non-secret readiness check. Hit this through your tunnel URL to confirm
 * Meta can reach the app AND that the WhatsApp env is configured. Reports
 * only booleans — never the token/secret values. */
export async function GET() {
  return Response.json({
    ok: true,
    service: "whatsapp",
    configured: whatsAppConfigured(),
    env: {
      WHATSAPP_TOKEN: !!process.env.WHATSAPP_TOKEN,
      WHATSAPP_PHONE_NUMBER_ID: !!process.env.WHATSAPP_PHONE_NUMBER_ID,
      WHATSAPP_VERIFY_TOKEN: !!process.env.WHATSAPP_VERIFY_TOKEN,
      WHATSAPP_APP_SECRET: !!process.env.WHATSAPP_APP_SECRET,
    },
    webhookPath: "/api/whatsapp/webhook",
    time: new Date().toISOString(),
  });
}
