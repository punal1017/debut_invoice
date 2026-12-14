import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { VendorForm } from "@/app/vendors/VendorForm";
import { uploadVendorDocument } from "@/app/actions";
import { SubmitButton } from "@/app/SubmitButton";
import { formatINR } from "@/lib/money";
import { STATUS_LABEL } from "@/lib/status-ui";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function VendorProfile({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser(["SUBMITTER", "HR", "ADMIN", "APPROVER"]);
  const canSeeAllInvoices = ["HR", "ADMIN"].includes(user.role);
  const { id } = await params;

  const vendor = await prisma.vendor.findUnique({
    where: { id },
    include: {
      submissions: {
        where: canSeeAllInvoices ? undefined : { submitterId: user.id },
        include: { extracted: true, tds: true, approvals: true, payments: true },
        orderBy: { createdAt: "desc" },
      },
    },
  });
  if (!vendor) notFound();

  const documents = canSeeAllInvoices
    ? await prisma.vendorDocument.findMany({ where: { vendorId: id }, orderBy: { uploadedAt: "desc" } })
    : [];
  const payments = vendor.submissions
    .flatMap((s) => s.payments.map((p) => ({ ...p, ref: s.reference ?? s.extracted?.invoiceNumber ?? "—", invoiceId: s.id })))
    .sort((a, b) => b.paidAt.getTime() - a.paidAt.getTime());

  return (
    <div>
      <h1>{vendor.name}</h1>

      <VendorForm vendor={vendor} readOnly={!canSeeAllInvoices} />

      {canSeeAllInvoices && (
        <div className="card">
          <h2>Agreements / contracts</h2>
          <ul>
            {documents.map((d) => (
              <li key={d.id}>
                <a href={`/api/vendor-file/${d.id}`} target="_blank">{d.title}</a>{" "}
                <span className="muted">({d.uploadedAt.toISOString().slice(0, 10)})</span>
              </li>
            ))}
            {documents.length === 0 && <li className="muted">No documents.</li>}
          </ul>
          <form action={uploadVendorDocument}>
            <input type="hidden" name="vendorId" value={vendor.id} />
            <div className="row2">
              <div>
                <label>Title</label>
                <input name="title" placeholder="e.g. Service agreement 2026" />
              </div>
              <div>
                <label>File</label>
                <input name="file" type="file" required />
              </div>
            </div>
            <div style={{ marginTop: 10 }}><SubmitButton className="secondary" pendingText="Uploading…">Upload document</SubmitButton></div>
          </form>
        </div>
      )}

      <div className="card">
        <h2>Invoice history</h2>
        <table>
          <thead><tr><th>Date</th><th>Invoice #</th><th>Taxable</th><th>TDS</th><th>Status</th></tr></thead>
          <tbody>
            {vendor.submissions.map((s) => (
              <tr key={s.id}>
                <td>{s.createdAt.toISOString().slice(0, 10)}</td>
                <td>
                  {user.role === "SUBMITTER"
                    ? s.reference ?? s.extracted?.invoiceNumber ?? "—"
                    : <a href={canSeeAllInvoices && s.status === "PENDING_HR_REVIEW" ? `/review/${s.id}` : `/invoices/${s.id}`}>{s.reference ?? s.extracted?.invoiceNumber ?? "—"}</a>}
                </td>
                <td>{s.extracted?.taxableValuePaise != null ? formatINR(s.extracted.taxableValuePaise) : "—"}</td>
                <td>{s.tds ? `${s.tds.section} ${s.tds.ratePercent}%` : "—"}</td>
                <td>{STATUS_LABEL[s.status] ?? s.status}</td>
              </tr>
            ))}
            {vendor.submissions.length === 0 && <tr><td colSpan={5} className="muted">No invoices to show.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h2>Payment history</h2>
        <div style={{ overflowX: "auto" }}>
        <table>
          <thead><tr><th>Paid on</th><th>Invoice</th><th>Value settled</th><th>TDS</th><th>Cash sent</th><th>Method</th><th>Ref</th></tr></thead>
          <tbody>
            {payments.map((p) => (
              <tr key={p.id}>
                <td>{p.paidAt.toISOString().slice(0, 10)}</td>
                <td><a href={`/invoices/${p.invoiceId}`}>{p.ref}</a></td>
                <td>{formatINR(p.grossPaise)}</td>
                <td>{formatINR(p.tdsPaise)}</td>
                <td><strong>{formatINR(p.cashPaise)}</strong></td>
                <td>{p.method ?? "—"}</td>
                <td>{p.reference ?? "—"}</td>
              </tr>
            ))}
            {payments.length === 0 && <tr><td colSpan={7} className="muted">No payments yet.</td></tr>}
          </tbody>
        </table>
        </div>
      </div>
    </div>
  );
}
