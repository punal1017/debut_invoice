import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { formatINR } from "@/lib/money";
import { summarizeInvoice } from "@/lib/payments/rules";
import { PaymentForm } from "@/app/payments/PaymentForm";

export const dynamic = "force-dynamic";

export default async function PaymentsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; paid?: string }>;
}) {
  await requireUser(["HR", "ADMIN"]);
  const { error, paid: justPaid } = await searchParams;

  const pending = await prisma.submission.findMany({
    where: { status: "READY_TO_PAY" },
    include: { extracted: true, tds: true, vendor: true, reimburse: true, approvals: true, payments: true },
    orderBy: { updatedAt: "asc" },
  });
  const history = await prisma.payment.findMany({
    orderBy: { paidAt: "desc" },
    take: 200,
    include: { submission: { include: { vendor: true, extracted: true } } },
  });

  return (
    <div>
      <div className="pageheader">
        <h1>Payments</h1>
        <div className="sub">Approved invoices awaiting payment, and every payment made.</div>
      </div>

      {justPaid && <div className="badge green" style={{ marginBottom: 12 }}>Payment recorded ✓</div>}
      {error && <div className="card" style={{ background: "#fee2e2", borderColor: "#ef4444" }}>{error}</div>}

      <h2>Pending payment ({pending.length})</h2>
      {pending.length === 0 && <div className="card muted">Nothing awaiting payment.</div>}
      {pending.map((r) => {
        const s = summarizeInvoice(r);
        return (
          <div className="card" key={r.id}>
            <div className="row2">
              <div>
                <strong>{r.vendor?.name ?? r.extracted?.vendorName ?? r.reimburse?.payeeName ?? "—"}</strong>
                <div className="muted">
                  <a href={`/invoices/${r.id}`}>{r.reference ?? r.extracted?.invoiceNumber ?? "invoice"}</a>
                  {" · "}{r.tds ? `TDS ${r.tds.section} ${r.tds.ratePercent}%` : "no TDS"}
                </div>
                <table style={{ marginTop: 8, maxWidth: 320 }}>
                  <tbody>
                    <tr><td>Invoice value</td><td style={{ textAlign: "right" }}>{formatINR(s.valuePaise)}</td></tr>
                    <tr><td>Approved</td><td style={{ textAlign: "right" }}>{formatINR(s.approvedPaise)}</td></tr>
                    <tr><td>Paid so far</td><td style={{ textAlign: "right" }}>{formatINR(s.paidGrossPaise)}</td></tr>
                    <tr><td><strong>Approved, to pay</strong></td><td style={{ textAlign: "right" }}><strong>{formatINR(s.approvedUnpaidPaise)}</strong></td></tr>
                    {s.toApprovePaise > 0 && <tr><td className="muted">Not yet approved</td><td className="muted" style={{ textAlign: "right" }}>{formatINR(s.toApprovePaise)}</td></tr>}
                  </tbody>
                </table>
                {r.vendor?.bankAccountNumber ? (
                  <div className="muted" style={{ marginTop: 6 }}>Bank: {r.vendor.bankName} · A/C {r.vendor.bankAccountNumber} · {r.vendor.bankIfsc}</div>
                ) : (
                  <div className="flag" style={{ marginTop: 6 }}>No bank details on vendor{r.vendor ? "" : " (no vendor linked)"}</div>
                )}
              </div>
              <PaymentForm
                submissionId={r.id}
                totalTdsPaise={s.totalTdsPaise}
                valuePaise={s.valuePaise}
                paidGrossPaise={s.paidGrossPaise}
                paidTdsPaise={s.paidTdsPaise}
                approvedUnpaidPaise={s.approvedUnpaidPaise}
              />
            </div>
          </div>
        );
      })}

      <h2 style={{ marginTop: 24 }}>Payment history</h2>
      <div className="card" style={{ overflowX: "auto" }}>
        <table>
          <thead><tr><th>Paid on</th><th>Invoice</th><th>Vendor</th><th>Value settled</th><th>TDS</th><th>Cash sent</th><th>Method</th><th>Ref</th></tr></thead>
          <tbody>
            {history.map((p) => (
              <tr key={p.id}>
                <td>{p.paidAt.toISOString().slice(0, 10)}</td>
                <td><a href={`/invoices/${p.submissionId}`}>{p.submission.reference ?? p.submission.extracted?.invoiceNumber ?? "—"}</a></td>
                <td>{p.submission.vendor?.name ?? p.submission.extracted?.vendorName ?? "—"}</td>
                <td>{formatINR(p.grossPaise)}</td>
                <td>{formatINR(p.tdsPaise)}</td>
                <td><strong>{formatINR(p.cashPaise)}</strong></td>
                <td>{p.method ?? "—"}</td>
                <td>{p.reference ?? "—"}</td>
              </tr>
            ))}
            {history.length === 0 && <tr><td colSpan={8} className="muted">No payments recorded yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
