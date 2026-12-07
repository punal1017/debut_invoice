import { prisma } from "./db";
import { getSetting } from "./settings";
import { invoiceDateOf } from "./ledger";
import { DEFAULT_FILE_PATTERN, FILE_PATTERN_KEY, invoiceFileName } from "./filename";

/** HR's file name for an invoice as it stands now (payment date = latest payment). */
export async function fileNameFor(submissionId: string): Promise<string | null> {
  const s = await prisma.submission.findUnique({
    where: { id: submissionId },
    include: { vendor: true, extracted: true, payments: { orderBy: { paidAt: "desc" }, take: 1 } },
  });
  if (!s) return null;
  const pattern = await getSetting(FILE_PATTERN_KEY, DEFAULT_FILE_PATTERN);
  return invoiceFileName(
    pattern,
    {
      vendor: s.vendor?.name ?? s.extracted?.vendorName ?? null,
      invoiceNumber: s.extracted?.invoiceNumber ?? null,
      billDate: invoiceDateOf(s.extracted?.invoiceDate, s.createdAt),
      payDate: s.payments[0]?.paidAt ?? null,
    },
    s.filePath,
  );
}
