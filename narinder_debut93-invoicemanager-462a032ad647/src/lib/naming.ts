/**
 * Invoice reference naming. A reference like "IT-2026-27-0001" is built from an
 * Admin-editable pattern. Pure — no I/O — so it is fully unit-tested; the
 * running number itself is allocated atomically in lib/reference.ts.
 *
 * Placeholders:
 *   {CAT}     category code (e.g. IT, INFRA)
 *   {FY}      Indian financial year, April–March (e.g. 2026-27)
 *   {YYYY}    calendar year   {MM}  calendar month (01–12)
 *   {VENDOR}  vendor name, letters/digits only, up to 8 characters
 *   {SEQ} / {SEQ:n}  running number, zero-padded to n digits (default 4)
 *
 * The running number restarts automatically whenever any other part changes,
 * because the counter is keyed by the pattern with everything but the number
 * filled in (see `scope`). So "{CAT}-{FY}-{SEQ}" counts per category per year.
 */

export const DEFAULT_NAMING_PATTERN = "{CAT}-{FY}-{SEQ:4}";

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** Calendar parts in IST, so dates near midnight land in the right month/year. */
function istParts(date: Date): { year: number; month: number } {
  const d = new Date(date.getTime() + IST_OFFSET_MS);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 };
}

/** Indian financial year for a date, e.g. 2026-04-01 → "2026-27". */
export function financialYear(date: Date): string {
  const { year, month } = istParts(date);
  const start = month >= 4 ? year : year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

export interface NamingContext {
  categoryCode: string;
  vendorName?: string | null;
  date: Date;
  /** The running number. Omit when only the scope is needed. */
  seq?: number;
}

/** Keep letters and digits only, upper-cased — safe in names and file paths. */
function slug(text: string | null | undefined, max: number): string {
  return (text ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, max);
}

const TOKEN = /\{([A-Z]+)(?::(\d+))?\}/g;
const KNOWN = new Set(["CAT", "FY", "YYYY", "MM", "VENDOR", "SEQ"]);
const MAX_SEQ_WIDTH = 8;

export function renderReference(
  pattern: string,
  ctx: NamingContext,
): { reference: string; scope: string } {
  const { year, month } = istParts(ctx.date);
  const cat = slug(ctx.categoryCode, 12) || "NA";
  const vendor = slug(ctx.vendorName, 8) || "NA";
  let width = 4;

  // Fill everything except the running number; "#" marks where it goes.
  // "#" can never come from the inputs, because slug() strips it.
  const scope = pattern.replace(TOKEN, (_m, name: string, arg?: string) => {
    switch (name) {
      case "CAT": return cat;
      case "FY": return financialYear(ctx.date);
      case "YYYY": return String(year);
      case "MM": return String(month).padStart(2, "0");
      case "VENDOR": return vendor;
      case "SEQ":
        if (arg) width = Math.min(Math.max(Number(arg), 1), MAX_SEQ_WIDTH);
        return "#";
      default: return "";
    }
  });

  const reference = scope.replace("#", String(ctx.seq ?? 0).padStart(width, "0"));
  return { reference, scope };
}

/** Returns an error message, or null when the pattern is acceptable. */
export function validatePattern(pattern: string): string | null {
  if (pattern.length > 60) return "Pattern is too long (60 characters at most).";

  let seqCount = 0;
  let unknown: string | null = null;
  let badWidth = false;
  for (const m of pattern.matchAll(TOKEN)) {
    const [, name, arg] = m;
    if (!KNOWN.has(name!)) unknown = name!;
    if (name === "SEQ") {
      seqCount++;
      if (arg !== undefined && (Number(arg) < 1 || Number(arg) > MAX_SEQ_WIDTH)) badWidth = true;
    }
  }
  if (unknown) return `Unknown placeholder {${unknown}}. Use CAT, FY, YYYY, MM, VENDOR or SEQ.`;
  if (badWidth) return `The running-number width must be between 1 and ${MAX_SEQ_WIDTH}.`;
  if (seqCount !== 1) return "Include exactly one running number, {SEQ} or {SEQ:4}, so names can't repeat.";

  // Whatever is left once the placeholders are removed must be plain text.
  const literal = pattern.replace(TOKEN, "");
  if (/[^A-Za-z0-9\-_/.]/.test(literal)) {
    return "Only letters, digits and - _ / . are allowed besides placeholders (invalid characters found).";
  }
  return null;
}

const EXT_BY_MIME: Record<string, string> = {
  "application/pdf": "pdf",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
};

/** Safe download/Drive file name for a reference, e.g. "IT-2026-27-0001.pdf". */
export function referenceToFilename(reference: string, mime: string): string {
  const base = reference.replace(/[\\/]+/g, "-").replace(/[^A-Za-z0-9._-]/g, "");
  return `${base}.${EXT_BY_MIME[mime] ?? "bin"}`;
}
