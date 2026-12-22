import { prisma } from "@/lib/db";
import { confirmReview, reprocess } from "@/app/actions";
import { SubmitButton } from "@/app/SubmitButton";
import { listActiveCategories } from "@/lib/categories";
import { NATURE_KEYS } from "@/lib/extraction/vision";
import { formatINR, fromPaise } from "@/lib/money";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

const FLAG_TEXT: Record<string, string> = {
  NO_PAN_20PCT: "No valid PAN — TDS at 20%",
  UNKNOWN_NATURE: "Pick the nature of expense",
  BELOW_THRESHOLD: "Below annual threshold — TDS may not apply yet",
  HR_OVERRIDE: "TDS set manually by HR",
  AMOUNT_MISMATCH: "Taxable + GST ≠ invoice total — check the amounts",
};

export default async function ReviewPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  await requireUser(["HR", "ADMIN"]);
  const { id } = await params;
  const { error } = await searchParams;
  const submission = await prisma.submission.findUnique({
    where: { id },
    include: {
      extracted: true,
      tds: true,
      vendor: true,
      auditLogs: { orderBy: { createdAt: "desc" }, take: 1 },
    },
  });
  if (!submission) notFound();

  const activeCategories = await listActiveCategories();
  const currentCategory = submission.categoryId
    ? await prisma.category.findUnique({ where: { id: submission.categoryId } })
    : null;
  const categoryOptions =
    currentCategory && !activeCategories.some((c) => c.id === currentCategory.id)
      ? [...activeCategories, currentCategory]
      : activeCategories;

  const lastNote = submission.auditLogs[0]?.note ?? "";
  const extractionFailed = /manual entry|Extraction failed/i.test(lastNote);
  const nothingExtracted =
    !submission.extracted?.vendorName && !submission.extracted?.taxableValuePaise;

  const e = submission.extracted;
  const tds = submission.tds;
  const flags: string[] = tds ? JSON.parse(tds.flags) : [];
  const confidence: Record<string, string> = e?.perFieldConfidence
    ? JSON.parse(e.perFieldConfidence)
    : {};
  const isPdf = submission.fileMime === "application/pdf";

  return (
    <div>
      <div className="pageheader">
        <h1>Review &amp; confirm</h1>
        <div className="sub">Check the AI-extracted fields and TDS, then send for approval.</div>
      </div>
      {(extractionFailed || nothingExtracted) && (
        <div className="card" style={{ background: "#fef3c7", borderColor: "#f59e0b" }}>
          <strong>Auto-extraction didn&apos;t fill these fields.</strong>
          <div className="muted" style={{ marginTop: 4 }}>
            {extractionFailed
              ? `Reason: ${lastNote}`
              : "The model returned no usable data for this file."}{" "}
            Please enter the details manually below.
          </div>
        </div>
      )}
      {submission.autoApproved && (
        <div className="card" style={{ background: "#eff6ff", borderColor: "#93c5fd" }}>
          <strong>Pre-approved.</strong> Uploaded by an Approver — once you confirm, it goes straight to
          Ready to pay, with no separate approval step.
        </div>
      )}
      <div className="row2">
        <div className="card">
          <h2>Invoice</h2>
          {isPdf ? (
            <a className="btn secondary" href={`/api/file/${submission.id}`} target="_blank">
              Open PDF
            </a>
          ) : (
            <img className="invoice" src={`/api/file/${submission.id}`} alt="invoice" />
          )}
          <form action={reprocess} style={{ marginTop: 12 }}>
            <input type="hidden" name="submissionId" value={submission.id} />
            <SubmitButton className="secondary" pendingText="Re-reading…">Re-run AI extraction</SubmitButton>
          </form>
        </div>

        <div className="card">
          <h2>Extracted details</h2>
          {flags.length > 0 && (
            <p>{flags.map((f) => <span className="flag" key={f} title={f}>{FLAG_TEXT[f] ?? f}</span>)}</p>
          )}
          <form action={confirmReview}>
            <input type="hidden" name="submissionId" value={submission.id} />

            <div className="row2">
              <div>
                <label>Category</label>
                <select name="categoryId" defaultValue={submission.categoryId ?? ""} required>
                  {!submission.categoryId && <option value="" disabled>Choose…</option>}
                  {categoryOptions.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}{c.active ? "" : " (inactive)"}</option>
                  ))}
                </select>
              </div>
              <div>
                <label>Reference</label>
                <input value={submission.reference ?? "Assigned when you confirm"} disabled readOnly />
              </div>
            </div>

            <label>Vendor name {confidence.vendorName === "low" && <em className="flag">low conf</em>}</label>
            <input name="vendorName" defaultValue={e?.vendorName ?? ""} />

            <div className="row2">
              <div>
                <label>Vendor PAN</label>
                <input name="vendorPan" defaultValue={e?.vendorPan ?? ""} placeholder="ABCDE1234F" />
              </div>
              <div>
                <label>Vendor GSTIN</label>
                <input name="vendorGstin" defaultValue={e?.vendorGstin ?? ""} />
              </div>
            </div>

            <div className="row2">
              <div>
                <label>Bank name {confidence.bankName === "low" && <em className="flag">low conf</em>}</label>
                <input name="bankName" defaultValue={e?.bankName ?? ""} />
              </div>
              <div>
                <label>Account holder name {confidence.bankAccountName === "low" && <em className="flag">low conf</em>}</label>
                <input name="bankAccountName" defaultValue={e?.bankAccountName ?? ""} />
              </div>
            </div>
            <div className="row2">
              <div>
                <label>Account number {confidence.bankAccountNumber === "low" && <em className="flag">low conf</em>}</label>
                <input name="bankAccountNumber" defaultValue={e?.bankAccountNumber ?? ""} />
              </div>
              <div>
                <label>IFSC code {confidence.bankIfsc === "low" && <em className="flag">low conf</em>}</label>
                <input name="bankIfsc" defaultValue={e?.bankIfsc ?? ""} />
              </div>
            </div>

            <label>Nature of expense (drives TDS section)</label>
            <select name="natureOfExpense" defaultValue={e?.natureOfExpense ?? ""}>
              <option value="">— select —</option>
              {NATURE_KEYS.map((k) => (
                <option key={k} value={k}>{k}</option>
              ))}
            </select>

            <div className="row2">
              <div>
                <label>Taxable value (₹, excl. GST)</label>
                <input
                  name="taxableValueRupees"
                  type="number"
                  step="0.01"
                  defaultValue={e?.taxableValuePaise != null ? fromPaise(e.taxableValuePaise) : ""}
                />
              </div>
              <div>
                <label>GST (₹)</label>
                <input
                  name="gstAmountRupees"
                  type="number"
                  step="0.01"
                  defaultValue={e?.gstAmountPaise != null ? fromPaise(e.gstAmountPaise) : 0}
                />
              </div>
            </div>
            <label>Invoice total (₹, as printed) <span className="muted">— used to cross-check the two above</span></label>
            <input
              name="totalAmountRupees"
              type="number"
              step="0.01"
              defaultValue={e?.totalAmountPaise != null ? fromPaise(e.totalAmountPaise) : ""}
            />

            <label>Description / purpose</label>
            <input name="description" defaultValue={submission.description ?? ""} />

            {submission.vendor && (
              <p className="muted" style={{ marginTop: 8 }}>
                Vendor master: <a href={`/vendors/${submission.vendor.id}`}>{submission.vendor.name}</a>
                {!submission.vendor.bankAccountNumber && " — no bank details yet"}
              </p>
            )}

            {error && <p className="error">{error}</p>}
            <div className="row2">
              <div>
                <label>TDS section override <span className="muted">(HR only, optional)</span></label>
                <input name="tdsSectionOverride" placeholder="e.g. 194J" defaultValue="" />
              </div>
              <div>
                <label>TDS rate % override <span className="muted">(blank = automatic, 0 = no TDS)</span></label>
                <input name="tdsRateOverride" type="number" step="0.01" min="0" max="100" defaultValue="" />
              </div>
            </div>

            {tds && (
              <div className="card" style={{ background: "#f9fafb", marginTop: 14 }}>
                <strong>TDS &amp; payable</strong>
                <table style={{ marginTop: 6 }}>
                  <tbody>
                    <tr><td>Taxable value</td><td style={{ textAlign: "right" }}>{formatINR(tds.deductibleBasePaise)}</td></tr>
                    <tr><td>+ GST</td><td style={{ textAlign: "right" }}>{formatINR(tds.netPayablePaise + tds.tdsAmountPaise - tds.deductibleBasePaise)}</td></tr>
                    <tr><td>− TDS ({tds.section || "—"} @ {tds.ratePercent}% of taxable value)</td><td style={{ textAlign: "right" }}>{formatINR(tds.tdsAmountPaise)}</td></tr>
                    <tr><td><strong>Net payable to vendor</strong></td><td style={{ textAlign: "right" }}><strong>{formatINR(tds.netPayablePaise)}</strong></td></tr>
                  </tbody>
                </table>
                <p className="muted">TDS is on the taxable value only (GST shown separately). Adjust the fields above and re-confirm to recompute.</p>
              </div>
            )}

            <div style={{ marginTop: 16 }}>
              <SubmitButton pendingText={submission.autoApproved ? "Confirming…" : "Sending for approval…"}>
                {submission.autoApproved ? "Confirm & send to payment" : "Confirm & send for approval"}
              </SubmitButton>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
