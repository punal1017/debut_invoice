import { prisma } from "@/lib/db";
import { formatINR } from "@/lib/money";
import { STATUSES } from "@/lib/workflow/status";
import { requireUser } from "@/lib/auth";
import { listActiveCategories } from "@/lib/categories";
import { summarizeInvoice } from "@/lib/payments/rules";
import { STATUS_BADGE, STATUS_LABEL } from "@/lib/status-ui";

export const dynamic = "force-dynamic";

const hrefFor = (r: { id: string; status: string }) =>
  r.status === "PENDING_HR_REVIEW" || r.status === "EXTRACTING" ? `/review/${r.id}` : `/invoices/${r.id}`;

export default async function RecordsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; type?: string; category?: string }>;
}) {
  await requireUser(["HR", "ADMIN"]);
  const { status, type, category } = await searchParams;
  const where: Record<string, string> = {};
  if (status) where.status = status;
  if (type) where.type = type;
  if (category) where.categoryId = category;
  const categories = await listActiveCategories();

  const rows = await prisma.submission.findMany({
    where,
    include: { extracted: true, tds: true, reimburse: true, category: true, approvals: true, payments: true },
    orderBy: { createdAt: "desc" },
    take: 200,
  });

  return (
    <div>
      <div className="pageheader" style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
        <div>
          <h1>Invoices</h1>
          <div className="sub">All submissions across the workflow — {rows.length} shown.</div>
        </div>
        <div>
          <a className="btn secondary" href="/api/export/payments">Export payments</a>{" "}
          <a className="btn secondary" href="/api/export/tds">Export TDS</a>
        </div>
      </div>
      <div className="card">
        <form method="get" className="row2" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))" }}>
          <div>
            <label>Status</label>
            <select name="status" defaultValue={status ?? ""}>
              <option value="">All</option>
              {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s] ?? s}</option>)}
            </select>
          </div>
          <div>
            <label>Type</label>
            <select name="type" defaultValue={type ?? ""}>
              <option value="">All</option>
              <option value="VENDOR_INVOICE">Vendor invoice</option>
              <option value="REIMBURSEMENT">Reimbursement</option>
            </select>
          </div>
          <div>
            <label>Category</label>
            <select name="category" defaultValue={category ?? ""}>
              <option value="">All</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div style={{ alignSelf: "end" }}>
            <button type="submit">Filter</button>
          </div>
        </form>
      </div>

      <div className="card">
        <div className="table-scroll">
          <table className="records-table">
            <thead>
              <tr>
                <th>Reference</th><th>Date</th><th>Category</th><th>Vendor / Payee</th><th>Type</th><th>Invoice value</th><th>TDS</th>
                <th>Paid</th><th>Balance</th><th>Status</th><th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const m = summarizeInvoice(r);
                const hasValue = m.valuePaise > 0;
                return (
                  <tr key={r.id}>
                    <td>{r.reference ?? "—"}</td>
                    <td>{r.createdAt.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</td>
                    <td>{r.category?.name ?? "—"}</td>
                    <td>{r.extracted?.vendorName ?? r.reimburse?.payeeName ?? "—"}</td>
                    <td>{r.type === "REIMBURSEMENT" ? "Reimb." : "Invoice"}</td>
                    <td>{hasValue ? formatINR(m.valuePaise) : r.extracted?.taxableValuePaise != null ? formatINR(r.extracted.taxableValuePaise) : "—"}</td>
                    <td>{r.tds ? `${r.tds.section} ${r.tds.ratePercent}%` : "—"}</td>
                    <td>{hasValue ? formatINR(m.paidGrossPaise) : "—"}</td>
                    <td>{hasValue && r.status !== "CLOSED" ? formatINR(m.valuePaise - m.paidGrossPaise) : "—"}</td>
                    <td><span className={`badge ${STATUS_BADGE[r.status] ?? "gray"}`}>{STATUS_LABEL[r.status] ?? r.status}</span></td>
                    <td><a href={hrefFor(r)}>Open</a></td>
                  </tr>
                );
              })}
              {rows.length === 0 && (
                <tr><td colSpan={11} className="muted">No records yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
