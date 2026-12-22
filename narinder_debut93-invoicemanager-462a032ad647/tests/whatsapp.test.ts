import { describe, it, expect } from "vitest";
import crypto from "node:crypto";
import { parseInbound, isInvoiceMessage } from "@/lib/whatsapp/inbound";
import { verifySignature } from "@/lib/whatsapp/signature";

const webhook = (messages: unknown[], name = "Ravi") => ({
  entry: [
    {
      changes: [
        {
          value: {
            contacts: [{ profile: { name }, wa_id: "919812345678" }],
            messages,
          },
        },
      ],
    },
  ],
});

describe("parseInbound", () => {
  it("parses an image message", () => {
    const m = parseInbound(
      webhook([{ from: "919812345678", id: "wamid.1", type: "image", image: { id: "MID1", mime_type: "image/jpeg" } }]),
    )[0]!;
    expect(m.from).toBe("919812345678");
    expect(m.senderName).toBe("Ravi");
    expect(m.media).toEqual({ id: "MID1", kind: "image", mime: "image/jpeg", filename: undefined });
  });

  it("parses a PDF document message", () => {
    const m = parseInbound(
      webhook([{ from: "91981", id: "wamid.2", type: "document", document: { id: "MID2", mime_type: "application/pdf", filename: "inv.pdf" } }]),
    )[0]!;
    expect(m.media?.kind).toBe("document");
    expect(m.media?.mime).toBe("application/pdf");
  });

  it("captures text but no media for text messages", () => {
    const m = parseInbound(webhook([{ from: "91981", id: "wamid.3", type: "text", text: { body: "hi" } }]))[0]!;
    expect(m.text).toBe("hi");
    expect(m.media).toBeUndefined();
  });

  it("returns nothing for a status-only payload", () => {
    expect(parseInbound({ entry: [{ changes: [{ value: { statuses: [{}] } }] }] })).toEqual([]);
  });
});

describe("isInvoiceMessage", () => {
  it("accepts images and PDF documents, rejects text and non-pdf docs", () => {
    const img = parseInbound(webhook([{ from: "1", id: "a", type: "image", image: { id: "x", mime_type: "image/png" } }]))[0]!;
    const pdf = parseInbound(webhook([{ from: "1", id: "b", type: "document", document: { id: "y", mime_type: "application/pdf" } }]))[0]!;
    const docx = parseInbound(webhook([{ from: "1", id: "c", type: "document", document: { id: "z", mime_type: "application/msword" } }]))[0]!;
    const txt = parseInbound(webhook([{ from: "1", id: "d", type: "text", text: { body: "hi" } }]))[0]!;
    expect(isInvoiceMessage(img)).toBe(true);
    expect(isInvoiceMessage(pdf)).toBe(true);
    expect(isInvoiceMessage(docx)).toBe(false);
    expect(isInvoiceMessage(txt)).toBe(false);
  });
});

describe("verifySignature", () => {
  const secret = "app-secret";
  const raw = '{"hello":"world"}';
  const good = "sha256=" + crypto.createHmac("sha256", secret).update(raw).digest("hex");

  it("accepts a correct signature", () => {
    expect(verifySignature(raw, good, secret)).toBe(true);
  });
  it("rejects a tampered body", () => {
    expect(verifySignature(raw + "x", good, secret)).toBe(false);
  });
  it("rejects a missing/short header", () => {
    expect(verifySignature(raw, null, secret)).toBe(false);
    expect(verifySignature(raw, "nope", secret)).toBe(false);
  });
  it("skips verification when no secret is configured (dev)", () => {
    expect(verifySignature(raw, null, undefined)).toBe(true);
  });
});
