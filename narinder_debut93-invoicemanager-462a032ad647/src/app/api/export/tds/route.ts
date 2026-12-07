import { apiUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fromPaise } from "@/lib/money";
import { toCsv, csvResponse } from "@/lib/csv";
import { invoiceValuePaise } from "@/lib/payments/rules";

/**
 * TDS report: the TDS actually deducted on each payment, by payment date, so it
 * lines up with what is deposited. "TaxablePortion" is the share of the
 * invoice's taxable value this payment covered.
 */
export async function GET() {
  if (!(await apiUser(["HR", "ADMIN"]))) return new Response("Unauthorized", { status: 401 });

  const payments = await prisma.payment.findMany({
    orderBy: [{ paidAt: "asc" }, { createdAt: "asc" }],
    include: { submission: { include: { extracted: true, tds: true, vendor: true } } },
  });

  const body = toCsv(
    ["PaidOn", "Reference", "Vendor", "PAN", "Section", "RatePercent", "TaxablePortion", "TDSDeducted", "PANPresent", "Flags"],
    payments.map((p) => {
      const t = p.submission.tds;
      const value = t ? invoiceValuePaise(t) : 0;
      const taxablePortion = t && value > 0 ? Math.round((t.deductibleBasePaise * p.grossPaise) / value) : 0;
      return [
        p.paidAt.toISOString().slice(0, 10),
        p.submission.reference ?? "",
        p.submission.vendor?.name ?? p.submission.extracted?.vendorName ?? "",
        p.submission.extracted?.vendorPan ?? "",
        t?.section ?? "",
        t?.ratePercent ?? "",
        fromPaise(taxablePortion),
        fromPaise(p.tdsPaise),
        t ? (t.panPresent ? "Y" : "N") : "",
        t ? (JSON.parse(t.flags) as string[]).join("|") : "",
      ];
    }),
  );
  return csvResponse("tds-report.csv", body);
}
