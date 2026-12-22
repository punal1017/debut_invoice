import { createSubmission } from "@/app/actions";
import { requireUser } from "@/lib/auth";
import { SubmitButton } from "@/app/SubmitButton";
import { listActiveCategories } from "@/lib/categories";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function UploadPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const user = await requireUser(["SUBMITTER", "HR", "ADMIN", "APPROVER"]);
  const { error } = await searchParams;
  const [categories, vendors] = await Promise.all([
    listActiveCategories(),
    prisma.vendor.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  return (
    <div style={{ maxWidth: 640 }}>
      <div className="pageheader">
        <h1>Upload invoice</h1>
        <div className="sub">Drop an invoice image or PDF — AI reads the details, then HR reviews.</div>
      </div>
      {user.role === "APPROVER" && (
        <div className="card" style={{ background: "#eff6ff", borderColor: "#93c5fd" }}>
          Invoices you upload are pre-approved. HR still checks the details, then they go straight to payment.
        </div>
      )}
      {error && <div className="card" style={{ background: "#fee2e2", borderColor: "#ef4444" }}>{error}</div>}
      <form action={createSubmission} className="card">
        <label htmlFor="categoryId">Category</label>
        <select id="categoryId" name="categoryId" defaultValue="" required>
          <option value="" disabled>Choose a category…</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>

        <label htmlFor="vendorId">Vendor (optional; for vendor invoices)</label>
        <select id="vendorId" name="vendorId" defaultValue="">
          <option value="">Choose a vendor if known</option>
          {vendors.map((vendor) => <option key={vendor.id} value={vendor.id}>{vendor.name}</option>)}
        </select>
        <p className="muted" style={{ marginTop: 6 }}>
          Need to add a vendor? Visit <a href="/vendors">Vendors</a>.
        </p>

        <label htmlFor="type">Submission type</label>
        <select id="type" name="type" defaultValue="VENDOR_INVOICE">
          <option value="VENDOR_INVOICE">Vendor invoice (pay the vendor)</option>
          <option value="REIMBURSEMENT">Reimbursement (pay back an employee)</option>
        </select>

        <label htmlFor="file">Invoice file (JPG, PNG, or PDF)</label>
        <input id="file" name="file" type="file" accept="image/*,application/pdf" required />
        <p className="muted">Maximum file size: 10 MB.</p>

        <label htmlFor="description">Description / purpose (optional)</label>
        <input id="description" name="description" placeholder="e.g. August development services" />

        <fieldset style={{ border: 0, padding: 0, marginTop: 12 }}>
          <p className="muted">Reimbursement details (only if reimbursement):</p>
          <div className="row2">
            <div>
              <label htmlFor="payeeName">Payee name</label>
              <input id="payeeName" name="payeeName" />
            </div>
            <div>
              <label htmlFor="payeeBankHint">Payee bank / UPI hint</label>
              <input id="payeeBankHint" name="payeeBankHint" />
            </div>
          </div>
          <label htmlFor="reason">Reason</label>
          <input id="reason" name="reason" />
        </fieldset>

        <div style={{ marginTop: 16 }}>
          <SubmitButton pendingText="Uploading & reading invoice…">Upload &amp; extract</SubmitButton>
        </div>
        <p className="muted" style={{ marginTop: 10 }}>
          After upload, the invoice is read by AI (a few seconds) — please wait for it to finish.
        </p>
      </form>
    </div>
  );
}
