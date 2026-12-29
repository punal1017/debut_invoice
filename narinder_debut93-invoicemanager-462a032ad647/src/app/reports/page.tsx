import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { formatINR } from "@/lib/money";
import { summarizeInvoice } from "@/lib/payments/rules";
import { summarize, parseDay, presetRange, type GroupBy } from "@/lib/ledger";
import { loadLedgerInvoices } from "@/lib/ledger-load";

export const dynamic = "force-dynamic";

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ by?: string; from?: string; to?: string; preset?: string }> }) {
  await requireUser(["HR", "ADMIN"]);
  const sp = await searchParams;
  const by: GroupBy = (["month", "fy", "vendor", "category"] as const).find((g) => g === sp.by) ?? "month";
  const pr = sp.preset ? presetRange(sp.preset) : null;
  const from = pr?.from ?? sp.from ?? "";
  const to = pr?.to ?? sp.to ?? "";
  const review = summarize(await loadLedgerInvoices(), by, { from: parseDay(from), to: parseDay(to, true) });
  const reviewTotal = review.reduce((a, r) => ({ count: a.count + r.count, inv: a.inv + r.invoicedPaise, paid: a.paid + r.paidPaise, tds: a.tds + r.tdsPaise, bal: a.bal + r.balancePaise }), { count: 0, inv: 0, paid: 0, tds: 0, bal: 0 });
  const tabs: [GroupBy, string][] = [["month", "Monthly"], ["fy", "Yearly (FY)"], ["vendor", "Vendor-wise"], ["category", "By category"]];

  const payments = await prisma.payment.findMany();
  const ready = await prisma.submission.findMany({
    where: { status: "READY_TO_PAY" },
    include: { tds: true, approvals: true, payments: true },
  });
  const paidTotal = payments.reduce((a, p) => a + p.cashPaise, 0); // cash actually sent
  const tdsTotal = payments.reduce((a, p) => a + p.tdsPaise, 0); // TDS actually deducted
  const pendingTotal = ready.reduce((a, s) => a + summarizeInvoice(s).approvedUnpaidPaise, 0); // approved, not yet paid (invoice value)

  return (
    <div>
      <div className="pageheader">
        <h1>Reports</h1>
        <div className="sub">Download payment and TDS reports for your records.</div>
      </div>

      <div className="grid grid-3 kpi-grid">
        <div className="kpi"><div className="lbl">Cash sent to vendors</div><div className="num">{formatINR(paidTotal)}</div></div>
        <div className="kpi"><div className="lbl">TDS deducted on payments</div><div className="num">{formatINR(tdsTotal)}</div></div>
        <div className="kpi"><div className="lbl">Approved, awaiting payment</div><div className="num">{formatINR(pendingTotal)}</div></div>
      </div>

      <div className="card" style={{ overflowX: "auto" }}>
        <h2>Invoice review</h2>
        <p className="muted">Confirmed invoices grouped by invoice date. Balance is the invoice value still unpaid (closed-short invoices count as nil).</p>
        <p>{tabs.map(([k, l]) => <a key={k} className={k === by ? "btn" : "btn secondary"} style={{ marginRight: 6 }} href={`/reports?by=${k}${from ? "&from=" + from : ""}${to ? "&to=" + to : ""}`}>{l}</a>)}</p>
        <form method="get" style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
          <input type="hidden" name="by" value={by} />
          <div><label>From</label><input type="date" name="from" defaultValue={from} /></div>
          <div><label>To</label><input type="date" name="to" defaultValue={to} /></div>
          <button className="btn" type="submit">Apply</button>
        </form>
        <p className="muted" style={{ marginTop: 8 }}>Quick pick: {[["month", "This month"], ["lastmonth", "Last month"], ["fy", "This FY"], ["lastfy", "Last FY"]].map(([k, l], i) => <span key={k}>{i > 0 && " · "}<a href={`/reports?by=${by}&preset=${k}`}>{l}</a></span>)} · <a href={`/reports?by=${by}`}>All time</a></p>
        <table>
          <thead><tr><th>{by === "month" ? "Month" : by === "fy" ? "Financial year" : by === "vendor" ? "Vendor" : "Category"}</th><th style={{ textAlign: "right" }}>Invoices</th><th style={{ textAlign: "right" }}>Invoiced</th><th style={{ textAlign: "right" }}>Approved</th><th style={{ textAlign: "right" }}>Paid</th><th style={{ textAlign: "right" }}>TDS</th><th style={{ textAlign: "right" }}>Balance</th></tr></thead>
          <tbody>
            {review.length === 0 && <tr><td colSpan={7} className="muted">No invoices in this period.</td></tr>}
            {review.map((r) => (
              <tr key={r.key}>
                <td>{r.label}</td>
                <td style={{ textAlign: "right" }}>{r.count}</td>
                <td style={{ textAlign: "right" }}>{formatINR(r.invoicedPaise)}</td>
                <td style={{ textAlign: "right" }}>{formatINR(r.approvedPaise)}</td>
                <td style={{ textAlign: "right" }}>{formatINR(r.paidPaise)}</td>
                <td style={{ textAlign: "right" }}>{formatINR(r.tdsPaise)}</td>
                <td style={{ textAlign: "right" }}>{formatINR(r.balancePaise)}</td>
              </tr>
            ))}
            {review.length > 0 && <tr><td><strong>Total</strong></td><td style={{ textAlign: "right" }}><strong>{reviewTotal.count}</strong></td><td style={{ textAlign: "right" }}><strong>{formatINR(reviewTotal.inv)}</strong></td><td /><td style={{ textAlign: "right" }}><strong>{formatINR(reviewTotal.paid)}</strong></td><td style={{ textAlign: "right" }}><strong>{formatINR(reviewTotal.tds)}</strong></td><td style={{ textAlign: "right" }}><strong>{formatINR(reviewTotal.bal)}</strong></td></tr>}
          </tbody>
        </table>
      </div>

      <div className="grid grid-3">
        <div className="card">
          <h2>Ledger</h2>
          <p className="muted">Running balance per vendor: invoices, payments and write-offs.</p>
          <a className="btn" href="/ledger">Open ledger</a> <a className="btn secondary" href="/api/export/ledger">CSV</a>
        </div>
        <div className="card">
          <h2>Payment list</h2>
          <p className="muted">One row per payment: date, invoice, vendor, value settled, TDS, cash sent, method, UTR and the balance after it.</p>
          <a className="btn" href="/api/export/payments">Download CSV</a>
        </div>
        <div className="card">
          <h2>TDS report</h2>
          <p className="muted">TDS actually deducted on each payment, by payment date, with section, rate and PAN status.</p>
          <a className="btn" href="/api/export/tds">Download CSV</a>
        </div>
      </div>
    </div>
  );
}
