# Phase 2 — WhatsApp intake & notifications (onboarding)

The code is built and tested. It goes live once you complete the Meta side
below. Provider: **Meta Cloud API (direct)**.

## What the code already does

- **Inbound** (`POST /api/whatsapp/webhook`): receives messages, verifies
  Meta's signature, downloads image/PDF invoices, creates a submission
  (`sourceChannel = WHATSAPP`), runs the same AI extraction + TDS pipeline,
  and replies "invoice received" to the sender.
- **Unknown senders**: accepted but flagged in the audit trail as
  "HR to attribute" (policy you chose). Known senders are matched by the
  `phone` field on their user record.
- **Verification** (`GET /api/whatsapp/webhook`): answers Meta's
  subscribe/challenge handshake using `WHATSAPP_VERIFY_TOKEN`.
- **Outbound**: `MetaWhatsAppClient.sendText` for acks/notifications; the
  sender is behind a `WhatsAppClient` interface, so Twilio/a BSP is a swap.

## One-time Meta setup

1. **Meta Business verification** — verify Debut Infotech in Meta Business
   Manager (needs company registration/GST docs; takes days to ~2 weeks).
2. **Create a WhatsApp app** at developers.facebook.com → add the
   "WhatsApp" product.
3. **Add a dedicated phone number** (a fresh SIM/virtual number NOT active
   in the normal WhatsApp app). This is the "invoice inbox" number people
   forward to. (The existing group cannot be used — the API can't read
   groups.)
4. Copy these into `.env`:
   - `WHATSAPP_PHONE_NUMBER_ID` — from the app's WhatsApp → API setup page.
   - `WHATSAPP_TOKEN` — a permanent token (via a System User in Business
     settings), not the 24h temporary one.
   - `WHATSAPP_APP_SECRET` — App settings → Basic → App Secret.
   - `WHATSAPP_VERIFY_TOKEN` — any string you invent; enter the same one in
     Meta's webhook config.
5. **Expose the webhook over HTTPS.** The dev server must be reachable at a
   public HTTPS URL. For local testing use a tunnel (e.g. `cloudflared` or
   `ngrok`) pointing at `http://localhost:3000`; in production use the dev
   server's real domain.
6. **Configure the webhook** in the Meta app: callback URL
   `https://<your-host>/api/whatsapp/webhook`, verify token =
   `WHATSAPP_VERIFY_TOKEN`, and **subscribe to the `messages` field**.
7. Send a test image to the number → it should appear in HR's review queue
   within seconds, and the sender should get the "received" reply.

## Notes

- Business-initiated messages (e.g. an approval ping outside the 24h
  window) require an **approved message template** in Meta. Acks sent within
  24h of the user messaging you are free-form text (already implemented).
- Cost at your volume is well under ₹1,000/month (Meta per-message only).
