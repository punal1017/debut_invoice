/**
 * The file name HR uses for each invoice, e.g.
 *   geniuscomputersystems_Invoice No._200_BillDt_01102026_PaymentDt_07102026
 * Separate from the internal reference (which must exist before payment): this
 * name is built from vendor, invoice number, bill date and the latest payment date.
 */
import path from "node:path";

export const FILE_PATTERN_KEY = "fileNamePattern";
export const DEFAULT_FILE_PATTERN = "{VENDOR}_Invoice No._{INVNO}_BillDt_{BILLDT}_PaymentDt_{PAYDT}";

const TOKENS = ["VENDOR", "INVNO", "BILLDT", "PAYDT"];

export interface FileNameContext {
  vendor: string | null;
  invoiceNumber: string | null;
  billDate: Date | null;
  /** Date of the latest payment, if any. */
  payDate: Date | null;
}

/** DDMMYYYY in IST. */
export function ddmmyyyy(d: Date): string {
  const t = new Date(d.getTime() + 5.5 * 3600_000);
  return `${String(t.getUTCDate()).padStart(2, "0")}${String(t.getUTCMonth() + 1).padStart(2, "0")}${t.getUTCFullYear()}`;
}

/** Error message, or null when the pattern is usable. */
export function validateFilePattern(pattern: string): string | null {
  const p = pattern.trim();
  if (!p) return "Enter a pattern.";
  if (p.length > 120) return "Pattern is too long.";
  if (/[\\/:*?"<>|]/.test(p.replace(/\{[A-Z]+\}/g, ""))) return 'Pattern cannot contain \\ / : * ? " < > |';
  for (const m of p.matchAll(/\{([^}]*)\}/g)) if (!TOKENS.includes(m[1]!)) return `Unknown placeholder {${m[1]}}. Use ${TOKENS.map((t) => `{${t}}`).join(", ")}.`;
  return null;
}

const safe = (s: string) => s.replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim();

/** The name without extension. Unknown parts read NA; an unpaid invoice reads Pending. */
export function invoiceFileBase(pattern: string, c: FileNameContext): string {
  const values: Record<string, string> = {
    VENDOR: (c.vendor ?? "").toLowerCase().replace(/[^a-z0-9]/g, "") || "vendor",
    INVNO: safe(c.invoiceNumber ?? "") || "NA",
    BILLDT: c.billDate ? ddmmyyyy(c.billDate) : "NA",
    PAYDT: c.payDate ? ddmmyyyy(c.payDate) : "Pending",
  };
  return pattern.replace(/\{([A-Z]+)\}/g, (_, k: string) => values[k] ?? "").slice(0, 200);
}

export function invoiceFileName(pattern: string, c: FileNameContext, storedPath: string): string {
  return invoiceFileBase(pattern, c) + (path.extname(storedPath) || "");
}
