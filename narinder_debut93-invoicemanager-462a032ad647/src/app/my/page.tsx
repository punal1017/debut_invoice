import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { formatINR } from "@/lib/money";
import { STATUS_BADGE, STATUS_LABEL } from "@/lib/status-ui";

export const dynamic = "force-dynamic";

export default async function MyPage() {
  const user = await requireUser(["SUBMITTER", "HR", "ADMIN", "APPROVER"]);
  const rows = await prisma.submission.findMany({
    where: { submitterId: user.id },
    include: { extracted: true, category: true },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  return (
    <div>
      <div className="pageheader" style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
        <div>
          <h1>My submissions</h1>
          <div className="sub">Invoices and reimbursements you&apos;ve uploaded.</div>
        </div>
        <a className="btn" href="/upload">+ Upload invoice</a>
      </div>
      <div className="card" style={{ marginTop: 16 }}>
        <table>
          <thead><tr><th>Reference</th><th>Category</th><th>Vendor</th><th>Type</th><th>Amount</th><th>Status</th><th>Uploaded</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{r.reference ?? "—"}</td>
                <td>{r.category?.name ?? "—"}</td>
                <td>{r.extracted?.vendorName ?? "—"}</td>
                <td>{r.type === "REIMBURSEMENT" ? "Reimb." : "Invoice"}</td>
                <td>{r.extracted?.taxableValuePaise != null ? formatINR(r.extracted.taxableValuePaise) : "—"}</td>
                <td><span className={`badge ${STATUS_BADGE[r.status] ?? "gray"}`}>{STATUS_LABEL[r.status] ?? r.status}</span></td>
                <td className="muted">{r.createdAt.toISOString().slice(0, 10)}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={7} className="muted">You haven&apos;t uploaded anything yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
