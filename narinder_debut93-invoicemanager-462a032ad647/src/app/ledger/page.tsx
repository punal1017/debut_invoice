import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { formatINR } from "@/lib/money";
import { buildLedger, parseDay, presetRange } from "@/lib/ledger";
import { loadLedgerInvoices } from "@/lib/ledger-load";

export const dynamic = "force-dynamic";

const day = (d: Date) => new Date(d.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
const PRESETS = [["month", "This month"], ["lastmonth", "Last month"], ["fy", "This FY"], ["lastfy", "Last FY"], ["all", "All time"]] as const;

export default async function LedgerPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; vendor?: string; preset?: string }> }) {
  await requireUser(["HR", "ADMIN"]);
  const sp = await searchParams;
  const p = sp.preset ? presetRange(sp.preset) : null;
  const from = p?.from ?? sp.from ?? "";
  const to = p?.to ?? sp.to ?? "";
  const vendorId = sp.vendor || undefined;

  const [invoices, vendors] = await Promise.all([
    loadLedgerInvoices({ vendorId }),
    prisma.vendor.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const { entries, opening, totals } = buildLedger(invoices, { from: parseDay(from), to: parseDay(to, true) });
  const qs = new URLSearchParams({ ...(from && { from }), ...(to && { to }), ...(vendorId && { vendor: vendorId }) }).toString();
  const kindLabel = { INVOICE: "Invoice", PAYMENT: "Payment", CLOSED: "Closed short" } as const;
  const openingTotal = [...opening.values()].reduce((a, b) => a + b, 0);

  return (
    <div>
      <div className="pageheader" style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
        <div>
          <h1>Ledger</h1>
          <div className="sub">Every invoice and payment per vendor, with the running balance still owed (invoice value, before TDS).</div>
        </div>
        <a className="btn" href={`/api/export/ledger${qs ? "?" + qs : ""}`}>Export CSV</a>
      </div>

      <div className="card">
        <form method="get" style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
          <div><label>From</label><input type="date" name="from" defaultValue={from} /></div>
          <div><label>To</label><input type="date" name="to" defaultValue={to} /></div>
          <div>
            <label>Vendor</label>
            <select name="vendor" defaultValue={vendorId ?? ""}>
              <option value="">All vendors</option>
              {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </div>
          <button className="btn" type="submit">Apply</button>
        </form>
        <p className="muted" style={{ marginTop: 10 }}>
          Quick pick: {PRESETS.map(([k, l], i) => <span key={k}>{i > 0 && " · "}<a href={`/ledger?preset=${k}${vendorId ? "&vendor=" + vendorId : ""}`}>{l}</a></span>)}
        </p>
      </div>

      <div className="grid grid-3 kpi-grid">
        <div className="kpi"><div className="lbl">Opening balance</div><div className="num">{formatINR(openingTotal)}</div></div>
        <div className="kpi"><div className="lbl">Invoiced in period</div><div className="num">{formatINR(totals.invoicedPaise)}</div></div>
        <div className="kpi"><div className="lbl">Settled in period</div><div className="num">{formatINR(totals.settledPaise)}</div></div>
      </div>

      <div className="card" style={{ overflowX: "auto" }}>
        <table>
          <thead><tr><th>Date</th><th>Vendor</th><th>Reference</th><th>Entry</th><th style={{ textAlign: "right" }}>Invoiced</th><th style={{ textAlign: "right" }}>Settled</th><th style={{ textAlign: "right" }}>TDS</th><th style={{ textAlign: "right" }}>Cash sent</th><th style={{ textAlign: "right" }}>Balance</th></tr></thead>
          <tbody>
            {entries.length === 0 && <tr><td colSpan={9} className="muted">No movements in this period.</td></tr>}
            {entries.map((e, i) => (
              <tr key={i}>
                <td>{day(e.date)}</td>
                <td>{e.vendorName}</td>
                <td><a href={`/invoices/${e.invoiceId}`}>{e.reference ?? e.invoiceNumber ?? "—"}</a></td>
                <td title={e.narration}>{kindLabel[e.kind]}</td>
                <td style={{ textAlign: "right" }}>{e.invoicedPaise ? formatINR(e.invoicedPaise) : ""}</td>
                <td style={{ textAlign: "right" }}>{e.settledPaise ? formatINR(e.settledPaise) : ""}</td>
                <td style={{ textAlign: "right" }}>{e.tdsPaise ? formatINR(e.tdsPaise) : ""}</td>
                <td style={{ textAlign: "right" }}>{e.cashPaise ? formatINR(e.cashPaise) : ""}</td>
                <td style={{ textAlign: "right" }}><strong>{formatINR(e.balancePaise)}</strong></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
