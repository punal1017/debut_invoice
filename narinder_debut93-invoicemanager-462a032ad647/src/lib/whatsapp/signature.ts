import crypto from "node:crypto";

/**
 * Verify Meta's X-Hub-Signature-256 header against the raw request body.
 * When no secret is configured (local dev), verification is skipped.
 */
export function verifySignature(raw: string, header: string | null, secret?: string): boolean {
  if (!secret) return true;
  if (!header?.startsWith("sha256=")) return false;
  const expected = crypto.createHmac("sha256", secret).update(raw).digest("hex");
  const given = header.slice("sha256=".length);
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
