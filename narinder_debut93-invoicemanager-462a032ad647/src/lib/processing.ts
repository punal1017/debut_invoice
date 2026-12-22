import { prisma } from "@/lib/db";
import { readUpload } from "@/lib/storage";
import { extractInvoice } from "@/lib/extraction/vision";
import { suggestTds } from "@/lib/tds/engine";
import { loadTdsRules } from "@/lib/tds/load";
import { toPaise } from "@/lib/money";
import { transition } from "@/lib/audit";
import { findOrCreateVendor } from "@/lib/vendor";

/** Basic PAN sanity check: ABCDE1234F shape. */
export function isValidPan(pan: string | null | undefined): boolean {
  return !!pan && /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan.trim().toUpperCase());
}

/**
 * Extract fields for a submission and store them plus an initial TDS
 * suggestion. Upserts refresh existing rows so this is safe to re-run.
 * Returns true on success, false if extraction failed. Does NOT change
 * status — callers decide the transition.
 */
export async function runExtractionAndSuggest(submissionId: string): Promise<boolean> {
  const submission = await prisma.submission.findUniqueOrThrow({
    where: { id: submissionId },
    select: { filePath: true, fileMime: true, vendorId: true },
  });
  const buffer = await readUpload(submission.filePath);
  const extracted = await extractInvoice(buffer, submission.fileMime);

  const data = {
    vendorName: extracted.vendorName,
    vendorPan: extracted.vendorPan,
    vendorGstin: extracted.vendorGstin,
    bankName: extracted.bankName,
    bankAccountName: extracted.bankAccountName,
    bankAccountNumber: extracted.bankAccountNumber,
    bankIfsc: extracted.bankIfsc,
    invoiceNumber: extracted.invoiceNumber,
    invoiceDate: extracted.invoiceDate,
    taxableValuePaise: extracted.taxableValueRupees != null ? toPaise(extracted.taxableValueRupees) : null,
    gstAmountPaise: extracted.gstAmountRupees != null ? toPaise(extracted.gstAmountRupees) : null,
    totalAmountPaise: extracted.totalAmountRupees != null ? toPaise(extracted.totalAmountRupees) : null,
    currency: extracted.currency,
    natureOfExpense: extracted.natureOfExpense,
    rawModelJson: JSON.stringify(extracted),
    perFieldConfidence: JSON.stringify(extracted.perFieldConfidence),
  };
  await prisma.extractedData.upsert({
    where: { submissionId },
    update: data,
    create: { submissionId, ...data },
  });

  // Initial TDS suggestion on the taxable value (fallback to total).
  const basePaise =
    (extracted.taxableValueRupees != null ? toPaise(extracted.taxableValueRupees) : null) ??
    (extracted.totalAmountRupees != null ? toPaise(extracted.totalAmountRupees) : 0);

  // Link (or create) the vendor master record from extracted identifiers.
  if (!submission.vendorId) {
    const vendorId = await findOrCreateVendor({
      name: extracted.vendorName,
      pan: extracted.vendorPan,
      gstin: extracted.vendorGstin,
    });
    if (vendorId) {
      await prisma.submission.update({ where: { id: submissionId }, data: { vendorId } });
    }
  }

  const panPresent = isValidPan(extracted.vendorPan);
  // If the taxable value was missing and we fell back to the invoice total,
  // that total already includes GST — don't add GST on top of it.
  const haveTaxable = extracted.taxableValueRupees != null;
  const suggestion = suggestTds({
    natureOfExpense: extracted.natureOfExpense ?? "",
    amountPaise: basePaise,
    gstPaise: haveTaxable && extracted.gstAmountRupees != null ? toPaise(extracted.gstAmountRupees) : 0,
    totalPaise: haveTaxable && extracted.totalAmountRupees != null ? toPaise(extracted.totalAmountRupees) : null,
    panPresent,
    pan: extracted.vendorPan,
    rules: await loadTdsRules(),
  });

  const tds = {
    section: suggestion.section,
    ratePercent: suggestion.ratePercent,
    deductibleBasePaise: suggestion.deductibleBasePaise,
    tdsAmountPaise: suggestion.tdsAmountPaise,
    netPayablePaise: suggestion.netPayablePaise,
    panPresent,
    flags: JSON.stringify(suggestion.flags),
    isSuggestionOnly: true,
  };
  await prisma.tdsAssessment.upsert({
    where: { submissionId },
    update: tds,
    create: { submissionId, ...tds },
  });

  return true;
}

/**
 * First-pass processing after upload: extract, then move to
 * PENDING_HR_REVIEW. On failure the submission is still moved to review
 * (with a note) so it is never lost.
 */
export async function processSubmission(submissionId: string): Promise<void> {
  try {
    await runExtractionAndSuggest(submissionId);
    await transition(submissionId, "PENDING_HR_REVIEW", {
      note: "AI extraction complete; TDS suggested.",
    });
  } catch (err) {
    await transition(submissionId, "PENDING_HR_REVIEW", {
      note: `Extraction failed, needs manual entry: ${(err as Error).message}`,
    });
  }
}
