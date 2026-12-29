import { prisma } from "@/lib/db";
import { requireUser, homePathForRole } from "@/lib/auth";
import { redirect } from "next/navigation";
import { formatINR } from "@/lib/money";
import { Donut, PaymentBars, type MonthBar } from "@/app/charts";
import { Icon } from "@/app/Icon";
import { summarizeInvoice } from "@/lib/payments/rules";
import { STATUS_BADGE, STATUS_LABEL } from "@/lib/status-ui";

export const dynamic = "force-dynamic";

const INVOICE_STATUSES = ["PENDING_HR_REVIEW", "PENDING_APPROVAL", "APPROVED", "READY_TO_PAY", "PARTLY_PAID", "PAID", "CLOSED", "REJECTED"];
const APPROVED_STATES = ["APPROVED", "READY_TO_PAY", "PARTLY_PAID", "PAID", "CLOSED"];

function amountOf(s: { extracted: { taxableValuePaise: number | null; totalAmountPaise: number | null } | null }) {
  return s.extracted?.taxableValuePaise ?? s.extracted?.totalAmountPaise ?? 0;
}
function timeAgo(d: Date) {
  const h = Math.floor((Date.now() - d.getTime()) / 3.6e6);
  if (h < 1) return "just now";
  if (h < 24) return `${h} hr${h > 1 ? "s" : ""} ago`;
  const days = Math.floor(h / 24);
  return `${days} day${days > 1 ? "s" : ""} ago`;
}
function monthKey(d: Date) { return d.toLocaleString("en-US", { month: "short" }); }

function payStatus(status: string): [string, string] {
  if (status === "PAID") return ["Completed", "green"];
  if (status === "PARTLY_PAID") return ["Part paid", "purple"];
  if (status === "READY_TO_PAY") return ["Pending", "amber"];
  if (status === "CLOSED") return ["Closed short", "gray"];
  if (status === "REJECTED") return ["—", "gray"];
  return ["Not initiated", "gray"];
}
/** Where a row should open: the review screen while HR still has to confirm it, otherwise the invoice page. */
const hrefFor = (s: { id: string; status: string }) =>
  s.status === "PENDING_HR_REVIEW" || s.status === "EXTRACTING" ? `/review/${s.id}` : `/invoices/${s.id}`;

const TABS: { key: string; label: string; match: (s: string) => boolean }[] = [
  { key: "all", label: "All", match: () => true },
  { key: "pending", label: "Pending", match: (s) => s === "PENDING_HR_REVIEW" || s === "PENDING_APPROVAL" },
  { key: "approved", label: "Approved", match: (s) => APPROVED_STATES.includes(s) },
  { key: "rejected", label: "Rejected", match: (s) => s === "REJECTED" },
  { key: "payment_pending", label: "Payment Pending", match: (s) => s === "READY_TO_PAY" },
  { key: "partly_paid", label: "Partly paid", match: (s) => s === "PARTLY_PAID" },
  { key: "paid", label: "Paid", match: (s) => s === "PAID" },
];

export default async function Home({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await requireUser();
  if (user.role !== "HR" && user.role !== "ADMIN") redirect(homePathForRole(user.role));
  const { tab } = await searchParams;
  const activeTab = TABS.find((t) => t.key === tab) ?? TABS[0]!;

  const subs = await prisma.submission.findMany({
    where: { status: { in: INVOICE_STATUSES } },
    include: { extracted: true, tds: true, vendor: true, reimburse: true, approvals: true, payments: true },
    orderBy: { createdAt: "desc" },
  });

  const count = (f: (s: string) => boolean) => subs.filter((s) => f(s.status)).length;
  const total = subs.length;
  const pendingApprovals = count((s) => s === "PENDING_APPROVAL");
  const approved = count((s) => APPROVED_STATES.includes(s));
  const paid = count((s) => s === "PAID");
  const partlyPaid = count((s) => s === "PARTLY_PAID");
  /** Invoice value when HR has confirmed it, otherwise the taxable value read from the file. */
  const valueOf = (s: (typeof subs)[number]) => summarizeInvoice(s).valuePaise || amountOf(s);

  // Month-over-month trend on created invoices.
  const now = new Date();
  const thisMonth = subs.filter((s) => s.createdAt.getMonth() === now.getMonth() && s.createdAt.getFullYear() === now.getFullYear()).length;
  const lm = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const lastMonth = subs.filter((s) => s.createdAt.getMonth() === lm.getMonth() && s.createdAt.getFullYear() === lm.getFullYear()).length;
  const trendPct = lastMonth ? Math.round(((thisMonth - lastMonth) / lastMonth) * 100) : null;
  const trend = (
    <span className="trend">
      {trendPct === null ? <span className="muted">new this month</span>
        : <><span className={trendPct >= 0 ? "up" : "down"}>{trendPct >= 0 ? "↑" : "↓"} {Math.abs(trendPct)}%</span> vs last month</>}
    </span>
  );

  const recent = subs.filter((s) => activeTab.match(s.status)).slice(0, 6);
  const approvalReqs = subs.filter((s) => s.status === "PENDING_APPROVAL").slice(0, 4);

  // Donut
  const donut = [
    { label: "Pending", value: count((s) => s === "PENDING_HR_REVIEW" || s === "PENDING_APPROVAL"), color: "#f59e0b" },
    { label: "Approved", value: approved, color: "#22c55e" },
    { label: "Rejected", value: count((s) => s === "REJECTED"), color: "#ef4444" },
  ];

  // Payment overview: last 6 months
  const months: MonthBar[] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const sameMonth = (x: Date) => x.getMonth() === d.getMonth() && x.getFullYear() === d.getFullYear();
    // Pending: approved but not yet paid, in the month of the latest approval (invoice value).
    const pending = subs
      .filter((s) => s.status === "READY_TO_PAY" && s.approvals.length > 0 && sameMonth(new Date(Math.max(...s.approvals.map((a) => a.createdAt.getTime())))))
      .reduce((a, s) => a + summarizeInvoice(s).approvedUnpaidPaise, 0);
    // Completed: invoice value settled by payments made in the month.
    const completed = subs
      .flatMap((s) => s.payments)
      .filter((p) => sameMonth(p.paidAt))
      .reduce((a, p) => a + p.grossPaise, 0);
    months.push({ label: monthKey(d), pending, completed });
  }

  // Top vendors by total taxable
  const byVendor = new Map<string, { name: string; count: number; total: number }>();
  for (const s of subs) {
    const name = s.vendor?.name ?? s.extracted?.vendorName ?? "—";
    const key = name.trim().toLowerCase();
    const v = byVendor.get(key) ?? { name, count: 0, total: 0 };
    v.count += 1; v.total += valueOf(s);
    byVendor.set(key, v);
  }
  const topVendors = [...byVendor.values()].sort((a, b) => b.total - a.total).slice(0, 5);

  return (
    <div>
      <div className="pageheader" style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
        <div>
          <h1>Accounts Dashboard</h1>
          <div className="sub">Manage invoices, approvals, vendors and payments in one place.</div>
        </div>
        <div className="daterange">
          <Icon name="calendar" size={16} />
          {new Date(now.getFullYear(), now.getMonth(), 1).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })} – {new Date(now.getFullYear(), now.getMonth() + 1, 0).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
          <Icon name="chevron" size={14} className="chev" />
        </div>
      </div>

      {/* KPI row */}
      <div className="grid grid-4 kpi-grid dashboard-kpis">
        <div className="kpi"><div className="top"><span className="tile blue"><Icon name="invoices" size={22} /></span><div><div className="num">{total}</div><div className="lbl">Total Invoices</div></div></div>{trend}</div>
        <div className="kpi"><div className="top"><span className="tile amber"><Icon name="approvals" size={22} /></span><div><div className="num">{pendingApprovals}</div><div className="lbl">Pending Approvals</div></div></div><div className="trend"><span className="muted">awaiting director</span></div></div>
        <div className="kpi"><div className="top"><span className="tile green"><Icon name="approvals" size={22} /></span><div><div className="num">{approved}</div><div className="lbl">Approved Invoices</div></div></div><div className="trend"><span className="muted">cleared for payment</span></div></div>
        <div className="kpi"><div className="top"><span className="tile purple"><Icon name="payments" size={22} /></span><div><div className="num">{paid}</div><div className="lbl">Payments Completed</div></div></div><div className="trend"><span className="muted">{partlyPaid} partly paid</span></div></div>
      </div>

      {/* Main grid */}
      <div className="grid grid-main dashboard-main">
        <div>
          <div className="card">
            <div className="section-head">
              <h2 style={{ margin: 0 }}>Recent Invoices</h2>
              <a className="btn" href="/upload">+ New Invoice</a>
            </div>
            <div className="tabs">
              {TABS.map((t) => (
                <a key={t.key} className={`tab${t.key === activeTab.key ? " active" : ""}`} href={t.key === "all" ? "/" : `/?tab=${t.key}`}>
                  {t.label} ({subs.filter((s) => t.match(s.status)).length})
                </a>
              ))}
            </div>
            <div style={{ overflowX: "auto" }}>
              <table>
                <thead><tr>
                  <th style={{ width: 34 }}><input type="checkbox" disabled style={{ width: 15 }} /></th>
                  <th>Invoice No.</th><th>Vendor</th><th>Date</th><th>Amount</th><th>Status</th><th>Payment</th><th></th>
                </tr></thead>
                <tbody>
                  {recent.map((s) => {
                    const [pl, pc] = payStatus(s.status);
                    const invNo = s.reference ?? s.extracted?.invoiceNumber ?? `INV-${s.id.slice(-6).toUpperCase()}`;
                    return (
                      <tr key={s.id}>
                        <td><input type="checkbox" disabled style={{ width: 15 }} /></td>
                        <td><a href={hrefFor(s)} style={{ fontWeight: 600 }}>{invNo}</a></td>
                        <td>{s.vendor?.name ?? s.extracted?.vendorName ?? s.reimburse?.payeeName ?? "—"}</td>
                        <td className="muted">{s.createdAt.toISOString().slice(0, 10)}</td>
                        <td>{formatINR(valueOf(s))}</td>
                        <td><span className={`badge ${STATUS_BADGE[s.status]}`}>{STATUS_LABEL[s.status]}</span></td>
                        <td><span className={`badge ${pc}`}>{pl}</span></td>
                        <td><a href={hrefFor(s)} className="rowmenu" aria-label="Open"><Icon name="more" size={16} /></a></td>
                      </tr>
                    );
                  })}
                  {recent.length === 0 && <tr><td colSpan={8} className="muted">No invoices in this view.</td></tr>}
                </tbody>
              </table>
            </div>
            <div className="section-head" style={{ marginTop: 14, marginBottom: 0 }}>
              <span className="muted">Showing {recent.length ? 1 : 0}–{recent.length} of {subs.filter((s) => activeTab.match(s.status)).length} invoices</span>
              <a className="btn secondary" href="/records">View all invoices</a>
            </div>
          </div>

          <div className="grid grid-2">
            <div className="card">
              <h2>Invoice Status</h2>
              <Donut segments={donut} total={total} />
            </div>
            <div className="card">
              <h2>Payment Overview</h2>
              <PaymentBars data={months} />
            </div>
          </div>
        </div>

        <div>
          <div className="card">
            <h2>Quick Actions</h2>
            <div className="qa">
              <a href="/upload"><span className="ic tile blue"><Icon name="upload" size={17} /></span>Upload Invoice</a>
              <a href="/vendors/new"><span className="ic tile green"><Icon name="user-plus" size={17} /></span>Add Vendor</a>
              <a href="/payments"><span className="ic tile purple"><Icon name="payments" size={17} /></span>Process Payments</a>
              <a href="/reports"><span className="ic tile amber"><Icon name="reports" size={17} /></span>Generate Report</a>
            </div>
          </div>

          <div className="card">
            <div className="section-head"><h2 style={{ margin: 0 }}>Approval Requests</h2><a href="/records?status=PENDING_APPROVAL">View all</a></div>
            {approvalReqs.map((s) => (
              <a className="listrow" key={s.id} href={hrefFor(s)} style={{ textDecoration: "none", color: "inherit" }}>
                <span className="dot"><Icon name="invoices" size={17} /></span>
                <div>
                  <div style={{ fontWeight: 600 }}>{s.extracted?.invoiceNumber ?? "Invoice"}</div>
                  <div className="muted" style={{ fontSize: 12 }}>{s.vendor?.name ?? s.extracted?.vendorName ?? "—"} · {timeAgo(s.createdAt)}</div>
                </div>
                <div className="amt" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <strong>{formatINR(summarizeInvoice(s).toApprovePaise || valueOf(s))}</strong>
                  <Icon name="chevron" size={15} className="chev" />
                </div>
              </a>
            ))}
            {approvalReqs.length === 0 && <div className="muted">Nothing pending approval.</div>}
          </div>

          <div className="card">
            <div className="section-head"><h2 style={{ margin: 0 }}>Top Vendors</h2><a href="/vendors">View all</a></div>
            <table>
              <thead><tr><th>Vendor</th><th>Invoices</th><th>Total</th></tr></thead>
              <tbody>
                {topVendors.map((v) => (
                  <tr key={v.name}><td>{v.name}</td><td>{v.count}</td><td>{formatINR(v.total)}</td></tr>
                ))}
                {topVendors.length === 0 && <tr><td colSpan={3} className="muted">No vendors yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
