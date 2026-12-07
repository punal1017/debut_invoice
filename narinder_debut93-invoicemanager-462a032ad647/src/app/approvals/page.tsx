import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { approveInApp } from "@/app/actions";
import { SubmitButton } from "@/app/SubmitButton";
import { ApprovalSummary } from "@/app/ApprovalSummary";
import { summarizeInvoice } from "@/lib/payments/rules";

export const dynamic = "force-dynamic";

export default async function ApprovalsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  await requireUser(["APPROVER", "ADMIN"]);
  const { error } = await searchParams;
  const rows = await prisma.submission.findMany({
    where: { status: "PENDING_APPROVAL" },
    include: { extracted: true, tds: true, reimburse: true, vendor: true, approvals: true, payments: true },
    orderBy: { createdAt: "asc" },
  });

  return (
    <div>
      <div className="pageheader">
        <h1>Approvals</h1>
        <div className="sub">{rows.length} invoice{rows.length === 1 ? "" : "s"} awaiting your decision.</div>
      </div>
      {error && <div className="card" style={{ background: "#fee2e2", borderColor: "#ef4444" }}>{error}</div>}
      {rows.length === 0 && <div className="card">Nothing to approve right now. 🎉</div>}
      {rows.map((r) => {
        const s = summarizeInvoice(r);
        return (
          <div className="card" key={r.id}>
            <div className="row2">
              <div>
                <strong>{r.vendor?.name ?? r.extracted?.vendorName ?? r.reimburse?.payeeName ?? "—"}</strong>
                <div className="muted">
                  <a href={`/invoices/${r.id}`}>{r.reference ?? r.type}</a> · PAN {r.extracted?.vendorPan ?? "—"}
                  {r.tds && <> · TDS {r.tds.section} @ {r.tds.ratePercent}%</>}
                </div>
                <div style={{ marginTop: 8 }}>
                  <ApprovalSummary
                    valuePaise={s.valuePaise}
                    approvedPaise={s.approvedPaise}
                    paidGrossPaise={s.paidGrossPaise}
                    toApprovePaise={s.toApprovePaise}
                    totalTdsPaise={s.totalTdsPaise}
                  />
                </div>
                <p style={{ marginTop: 8 }}>
                  <a className="btn secondary" href={`/api/file/${r.id}`} target="_blank">View invoice</a>
                </p>
              </div>
              <form action={approveInApp} style={{ alignSelf: "center" }}>
                <input type="hidden" name="submissionId" value={r.id} />
                <label>Amount to approve (₹)</label>
                <input
                  name="amountRupees"
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={s.toApprovePaise / 100}
                  defaultValue={s.toApprovePaise / 100}
                  required
                />
                <div style={{ marginTop: 10 }}>
                  <SubmitButton name="decision" value="approve" pendingText="Approving…">Approve this amount</SubmitButton>{" "}
                  <SubmitButton name="decision" value="reject" className="danger" pendingText="Declining…">
                    {s.approvedPaise > 0 ? "Decline the balance" : "Reject"}
                  </SubmitButton>
                </div>
              </form>
            </div>
          </div>
        );
      })}
    </div>
  );
}
