/**
 * Copies invoices into a Google Drive folder shared with the CA. Uses a service
 * account (no extra npm package): sign a JWT, swap it for a token, upload.
 * Off unless GOOGLE_SERVICE_ACCOUNT_JSON and GOOGLE_DRIVE_FOLDER_ID are set.
 */
import { createSign } from "node:crypto";
import path from "node:path";

interface ServiceAccount { client_email: string; private_key: string }

function account(): ServiceAccount | null {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) return null;
  try {
    const json = raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
    const a = JSON.parse(json) as ServiceAccount;
    return a.client_email && a.private_key ? a : null;
  } catch {
    return null;
  }
}

export const driveConfigured = (): boolean => !!account() && !!process.env.GOOGLE_DRIVE_FOLDER_ID;

/** "IT-2026-27-0001 - Acme Cloud.pdf": the invoice's reference + vendor, safe for Drive. */
export function driveFileName(reference: string | null, vendor: string | null, storedPath: string): string {
  const ext = path.extname(storedPath) || "";
  const clean = (s: string) => s.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
  const base = [reference, vendor].filter(Boolean).map((x) => clean(x!)).filter(Boolean).join(" - ") || "invoice";
  return `${base.slice(0, 150)}${ext}`;
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64url");

export function signJwt(claims: Record<string, unknown>, privateKey: string): string {
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const body = b64url(JSON.stringify(claims));
  const sig = createSign("RSA-SHA256").update(`${head}.${body}`).sign(privateKey);
  return `${head}.${body}.${b64url(sig)}`;
}

export function multipartBody(meta: object, mime: string, data: Buffer, boundary: string): Buffer {
  return Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`),
    data,
    Buffer.from(`\r\n--${boundary}--`),
  ]);
}

async function accessToken(a: ServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const jwt = signJwt({ iss: a.client_email, scope: "https://www.googleapis.com/auth/drive.file", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3000 }, a.private_key);
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: jwt }),
  });
  const json = (await res.json()) as { access_token?: string; error_description?: string };
  if (!res.ok || !json.access_token) throw new Error(`Google sign-in failed: ${json.error_description ?? res.status}`);
  return json.access_token;
}

/** Upload one file into the configured folder. Throws with a readable message on failure. */
export async function uploadToDrive(input: { name: string; mime: string; data: Buffer }): Promise<{ id: string; url: string }> {
  const a = account();
  const folder = process.env.GOOGLE_DRIVE_FOLDER_ID;
  if (!a || !folder) throw new Error("Google Drive is not configured.");
  const token = await accessToken(a);
  const boundary = `inv${Date.now().toString(36)}`;
  const res = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,webViewLink", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": `multipart/related; boundary=${boundary}` },
    body: new Uint8Array(multipartBody({ name: input.name, parents: [folder] }, input.mime, input.data, boundary)),
  });
  const json = (await res.json()) as { id?: string; webViewLink?: string; error?: { message?: string } };
  if (!res.ok || !json.id) throw new Error(`Drive upload failed: ${json.error?.message ?? res.status}`);
  return { id: json.id, url: json.webViewLink ?? `https://drive.google.com/file/d/${json.id}/view` };
}

/** Rename a file already in Drive (the payment date joins the name once paid). */
export async function renameDriveFile(fileId: string, name: string): Promise<void> {
  const a = account();
  if (!a) throw new Error("Google Drive is not configured.");
  const token = await accessToken(a);
  const res = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  if (!res.ok) throw new Error(`Drive rename failed: ${res.status}`);
}
