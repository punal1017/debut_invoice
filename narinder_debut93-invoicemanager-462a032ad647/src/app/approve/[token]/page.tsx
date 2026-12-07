import { prisma } from "@/lib/db";
import { checkApprovalToken } from "@/lib/auth";
import { decideApproval } from "@/app/actions";
import { SubmitButton } from "@/app/SubmitButton";
import { ApprovalSummary } from "@/app/ApprovalSummary";
import { summarizeInvoice } from "@/lib/payments/rules";

export const dynamic = "force-dynamic";

export default async function ApprovePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ done?: string; error?: string }>;
}) {
  const { token } = await params;
  const { done, error } = await searchParams;

  if (done) {
    return (
      <div className="card">
        <h1>{done === "approve" ? "Approved ✓" : "Declined"}</h1>
        <p className="muted">Thank you — your decision has been recorded.</p>
      </div>
    );
  }

  const check = await checkApprovalToken(token);
  if (!check.ok) {
    return (
      <div className="card">
        <h1>Link {check.reason}</h1>
        <p className="muted">Please ask HR to send a fresh approval link.</p>
      </div>
    );
  }

  const submission = await prisma.submission.findUnique({
    where: { id: check.submissionId },
    include: { extracted: true, tds: true, reimburse: true, vendor: true, approvals: true, payments: true },
  });
  if (!submission) return <div className="card">Submission not found.</div>;

  const e = submission.extracted;
  const s = summarizeInvoice(submission);

  return (
    <div className="card" style={{ maxWidth: 560 }}>
      <h1>Invoice approval</h1>
      {error && <div className="card" style={{ background: "#fee2e2", borderColor: "#ef4444" }}>{error}</div>}
      <p>
        <strong>{submission.vendor?.name ?? e?.vendorName ?? submission.reimburse?.payeeName ?? "—"}</strong>
        <span className="muted"> · {submission.reference ?? e?.invoiceNumber ?? submission.type} · PAN {e?.vendorPan ?? "—"}</span>
      </p>

      <ApprovalSummary
        valuePaise={s.valuePaise}
        approvedPaise={s.approvedPaise}
        paidGrossPaise={s.paidGrossPaise}
        toApprovePaise={s.toApprovePaise}
        totalTdsPaise={s.totalTdsPaise}
      />

      <p style={{ marginTop: 12 }}>
        <a className="btn secondary" href={`/api/file/${submission.id}?t=${token}`} target="_blank">View invoice file</a>
      </p>

      <form action={decideApproval} style={{ marginTop: 16 }}>
        <input type="hidden" name="token" value={token} />
        <label>Amount to approve (₹ of invoice value)</label>
        <input
          name="amountRupees"
          type="number"
          step="0.01"
          min="0.01"
          max={s.toApprovePaise / 100}
          defaultValue={s.toApprovePaise / 100}
          required
        />
        <p className="muted" style={{ marginTop: 6 }}>
          Defaults to everything still to approve. Enter less to approve only part now — HR can pay up to what you approve,
          and ask you again for the rest. TDS is taken out of each payment in proportion.
        </p>
        <div style={{ marginTop: 12 }}>
          <SubmitButton name="decision" value="approve" pendingText="Approving…">Approve this amount</SubmitButton>{" "}
          <SubmitButton name="decision" value="reject" className="danger" pendingText="Declining…">
            {s.approvedPaise > 0 ? "Decline the balance" : "Reject"}
          </SubmitButton>
        </div>
      </form>
    </div>
  );
}
