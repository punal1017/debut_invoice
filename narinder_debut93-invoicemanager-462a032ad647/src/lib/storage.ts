import { mkdir, writeFile, readFile } from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

/** File storage abstracted behind a tiny interface so object storage can
 * replace the local filesystem later without touching callers. */

const UPLOAD_DIR = path.join(process.cwd(), "uploads");

const EXT_BY_MIME: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "application/pdf": "pdf",
};

export function extensionForMime(mime: string): string {
  return EXT_BY_MIME[mime] ?? "bin";
}

export async function saveUpload(buffer: Buffer, mime: string): Promise<string> {
  await mkdir(UPLOAD_DIR, { recursive: true });
  const name = `${crypto.randomUUID()}.${extensionForMime(mime)}`;
  const full = path.join(UPLOAD_DIR, name);
  await writeFile(full, buffer);
  return path.relative(process.cwd(), full);
}

export async function readUpload(relPath: string): Promise<Buffer> {
  return readFile(path.join(process.cwd(), relPath));
}
