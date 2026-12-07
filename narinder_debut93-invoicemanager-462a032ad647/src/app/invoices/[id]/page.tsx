import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { formatINR } from "@/lib/money";
import { summarizeInvoice } from "@/lib/payments/rules";
import { STATUS_BADGE, STATUS_LABEL } from "@/lib/status-ui";
import { requestBalanceApprovalAction, closeInvoiceShortAction, retryDriveUpload } from "@/app/actions";
import { SubmitButton } from "@/app/SubmitButton";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

const VIA: Record<string, string> = {
  PORTAL: "In the portal",
  LINK: "Email link",
  AUTO: "Auto (approver's own upload)",
  MIGRATED: "Before approvals were itemised",
};

function when(d: Date) {
  return d.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });
}

export default async function InvoiceDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const user = await requireUser(["HR", "ADMIN", "APPROVER"]);
  const { id } = await params;
  const { ok, error } = await searchParams;

  const sub = await prisma.submission.findUnique({
    where: { id },
    include: {
      vendor: true, extracted: true, tds: true, category: true, submitter: true,
      approvals: { orderBy: { createdAt: "asc" }, include: { approver: true } },
      payments: { orderBy: { paidAt: "asc" }, include: { recordedBy: true, bankTxns: true } },
      auditLogs: { orderBy: { createdAt: "desc" }, take: 30, include: { actor: true } },
    },
  });
  if (!sub) notFound();

  const s = summarizeInvoice(sub);
  const pct = (n: number) => (s.valuePaise > 0 ? Math.min(100, (n / s.valuePaise) * 100) : 0);
  const paidPct = pct(s.paidGrossPaise);
  const approvedUnpaidPct = pct(s.approvedUnpaidPaise);

  const canRequest = ["HR", "ADMIN"].includes(user.role) && sub.status === "PARTLY_PAID";
  const canClose = ["APPROVER", "ADMIN"].includes(user.role) && sub.status === "PARTLY_PAID";
  const e = sub.extracted;

  return (
    <div>
      <div className="pageheader" style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
        <div>
          <h1>{sub.reference ?? e?.invoiceNumber ?? "Invoice"}</h1>
          <div className="sub">
            {sub.vendor?.name ?? e?.vendorName ?? "—"}
            {sub.category && <> · {sub.category.name}</>}
            {" · uploaded by "}{sub.submitter.name}
          </div>
        </div>
        <div>
          <span className={`badge ${STATUS_BADGE[sub.status] ?? "gray"}`} style={{ fontSize: 14 }}>{STATUS_LABEL[sub.status] ?? sub.status}</span>{" "}
          <a className="btn secondary" href={`/api/file/${sub.id}`} target="_blank">View invoice file</a>
        </div>
      </div>

      {ok === "requested" && <div className="badge green" style={{ marginBottom: 12 }}>Approval requested — the approver has been emailed ✓</div>}
      {ok === "closed" && <div className="badge green" style={{ marginBottom: 12 }}>Invoice closed ✓</div>}
      {error && <div className="card" style={{ background: "#fee2e2", borderColor: "#ef4444" }}>{error}</div>}
      {(user.role === "HR" || user.role === "ADMIN") && (sub.driveUrl || sub.driveError) && (
        <div className="card" style={{ background: sub.driveError ? "#fef3c7" : "#f1f5f9" }}>
          {sub.driveUrl ? <>Saved to Google Drive: <a href={sub.driveUrl} target="_blank" rel="noreferrer">open copy</a></> : (
            <form action={retryDriveUpload} style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <input type="hidden" name="submissionId" value={sub.id} />
              <span>Google Drive copy failed: {sub.driveError}</span>
              <SubmitButton pendingText="Retrying…">Retry</SubmitButton>
            </form>
          )}
        </div>
      )}
      {sub.status === "CLOSED" && (
        <div className="card" style={{ background: "#f1f5f9" }}>
          <strong>Closed short.</strong> {sub.closedReason}
          {sub.closedAt && <span className="muted"> — {when(sub.closedAt)}</span>}
        </div>
      )}

      <div className="grid grid-2">
        <div className="card">
          <h2>Amounts</h2>
          <table>
            <tbody>
              <tr><td>Taxable value</td><td style={{ textAlign: "right" }}>{e?.taxableValuePaise != null ? formatINR(e.taxableValuePaise) : "—"}</td></tr>
              <tr><td>GST</td><td style={{ textAlign: "right" }}>{e?.gstAmountPaise != null ? formatINR(e.gstAmountPaise) : "—"}</td></tr>
              <tr><td><strong>Invoice value</strong></td><td style={{ textAlign: "right" }}><strong>{formatINR(s.valuePaise)}</strong></td></tr>
              <tr><td>Total TDS {sub.tds ? `(${sub.tds.section} @ ${sub.tds.ratePercent}%)` : ""}</td><td style={{ textAlign: "right" }}>{formatINR(s.totalTdsPaise)}</td></tr>
              <tr><td className="muted">Net to vendor after all TDS</td><td className="muted" style={{ textAlign: "right" }}>{formatINR(s.valuePaise - s.totalTdsPaise)}</td></tr>
            </tbody>
          </table>
        </div>

        <div className="card">
          <h2>Progress</h2>
          <div style={{ display: "flex", height: 14, borderRadius: 7, overflow: "hidden", background: "#e5e7eb", marginBottom: 10 }} aria-hidden>
            <div style={{ width: `${paidPct}%`, background: "#22c55e" }} />
            <div style={{ width: `${approvedUnpaidPct}%`, background: "#6366f1" }} />
          </div>
          <table>
            <tbody>
              <tr><td><span className="badge green">Paid</span></td><td style={{ textAlign: "right" }}>{formatINR(s.paidGrossPaise)}</td></tr>
              <tr><td><span className="badge blue">Approved, to pay</span></td><td style={{ textAlign: "right" }}>{formatINR(s.approvedUnpaidPaise)}</td></tr>
              <tr><td><span className="badge gray">Still to approve</span></td><td style={{ textAlign: "right" }}>{formatINR(s.toApprovePaise)}</td></tr>
              <tr><td className="muted">Cash sent so far / TDS deducted</td><td className="muted" style={{ textAlign: "right" }}>{formatINR(s.paidCashPaise)} / {formatINR(s.paidTdsPaise)}</td></tr>
            </tbody>
          </table>
        </div>
      </div>

      {(canRequest || canClose || sub.status === "READY_TO_PAY" || ["PENDING_HR_REVIEW", "EXTRACTING"].includes(sub.status)) && (
        <div className="card">
          <h2>Next step</h2>
          {["PENDING_HR_REVIEW", "EXTRACTING"].includes(sub.status) && ["HR", "ADMIN"].includes(user.role) && (
            <a className="btn" href={`/review/${sub.id}`}>Review and confirm</a>
          )}
          {sub.status === "READY_TO_PAY" && ["HR", "ADMIN"].includes(user.role) && (
            <a className="btn" href="/payments">Record a payment</a>
          )}
          {canRequest && (
            <form action={requestBalanceApprovalAction} style={{ marginBottom: 12 }}>
              <input type="hidden" name="submissionId" value={sub.id} />
              <p className="muted">Everything approved so far is paid. Ask the approver to approve the remaining {formatINR(s.toApprovePaise)}.</p>
              <SubmitButton pendingText="Sending…">Request approval for the balance</SubmitButton>
            </form>
          )}
          {canClose && (
            <form action={closeInvoiceShortAction}>
              <input type="hidden" name="submissionId" value={sub.id} />
              <p className="muted">Stop here: the remaining {formatINR(s.valuePaise - s.paidGrossPaise)} will not be paid (for example after a credit note). A reason is required and is kept in the audit trail.</p>
              <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 8 }}>
                <input name="reason" placeholder="Reason, e.g. credit note CN-123 for the balance" required minLength={3} />
                <SubmitButton className="danger" pendingText="Closing…">Close invoice short</SubmitButton>
              </div>
            </form>
          )}
        </div>
      )}

      <div className="card" style={{ overflowX: "auto" }}>
        <h2>Approvals</h2>
        <table>
          <thead><tr><th>When</th><th>Amount approved</th><th>By</th><th>How</th></tr></thead>
          <tbody>
            {sub.approvals.map((a) => (
              <tr key={a.id}>
                <td>{when(a.createdAt)}</td>
                <td><strong>{formatINR(a.amountPaise)}</strong></td>
                <td>{a.approver?.name ?? (a.via === "LINK" ? "Approver (via email link)" : "—")}</td>
                <td>{VIA[a.via] ?? a.via}</td>
              </tr>
            ))}
            {sub.approvals.length === 0 && <tr><td colSpan={4} className="muted">Nothing approved yet.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="card" style={{ overflowX: "auto" }}>
        <h2>Payments</h2>
        <table>
          <thead><tr><th>Paid on</th><th>Value settled</th><th>TDS</th><th>Cash sent</th><th>Method</th><th>Ref</th><th>Bank</th><th>Recorded by</th></tr></thead>
          <tbody>
            {sub.payments.map((p) => (
              <tr key={p.id}>
                <td>{when(p.paidAt)}</td>
                <td>{formatINR(p.grossPaise)}</td>
                <td>{formatINR(p.tdsPaise)}</td>
                <td><strong>{formatINR(p.cashPaise)}</strong></td>
                <td>{p.method ?? "—"}</td>
                <td>{p.reference ?? "—"}</td>
                <td>{p.bankTxns[0] ? <a href={`/statements/${p.bankTxns[0].statementId}`}>✓ {p.bankTxns[0].date}</a> : <span className="muted">not on a statement</span>}</td>
                <td>{p.recordedBy?.name ?? "—"}{p.migrated && <span className="muted"> (earlier record)</span>}</td>
              </tr>
            ))}
            {sub.payments.length === 0 && <tr><td colSpan={8} className="muted">No payments yet.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h2>History</h2>
        {sub.auditLogs.map((l) => (
          <div className="listrow" key={l.id} style={{ alignItems: "flex-start" }}>
            <div className="muted" style={{ minWidth: 150, fontSize: 12 }}>{when(l.createdAt)}</div>
            <div>
              {l.fromStatus && l.toStatus && <span className="muted">{STATUS_LABEL[l.fromStatus] ?? l.fromStatus} → {STATUS_LABEL[l.toStatus] ?? l.toStatus}. </span>}
              {l.note}
              {l.actor && <span className="muted"> — {l.actor.name}</span>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
