import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { formatINR } from "@/lib/money";
import { linkTxn, classifyTxn, resetTxn } from "@/app/actions";
import { TXN_CLASSES } from "@/lib/statement-classes";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function StatementDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; show?: string }> }) {
  await requireUser(["HR", "ADMIN"]);
  const { id } = await params;
  const { error, show } = await searchParams;
  const statement = await prisma.bankStatement.findUnique({
    where: { id },
    include: { txns: { orderBy: [{ date: "asc" }, { id: "asc" }], include: { payment: { include: { submission: { include: { vendor: true, extracted: true } } } } } } },
  });
  if (!statement) notFound();

  // Payments not yet on any statement, offered for manual linking.
  const free = await prisma.payment.findMany({
    where: { bankTxns: { none: {} } },
    orderBy: { paidAt: "desc" },
    include: { submission: { include: { vendor: true, extracted: true } } },
    take: 300,
  });
  const label = (p: (typeof free)[number]) =>
    `${p.paidAt.toISOString().slice(0, 10)} · ${p.submission.vendor?.name ?? p.submission.extracted?.vendorName ?? "?"} · ${p.submission.reference ?? ""} · ${formatINR(p.cashPaise)}${p.reference ? " · " + p.reference : ""}`;

  const count = (st: string) => statement.txns.filter((t) => t.status === st).length;
  const rows = show === "all" ? statement.txns : statement.txns.filter((t) => t.status !== "CREDIT");

  return (
    <div>
      <div className="pageheader">
        <h1>{statement.filename}</h1>
        <div className="sub">{statement.bankName} · <a href="/statements">← All statements</a></div>
      </div>
      {error && <div className="card" style={{ background: "#fee2e2", borderColor: "#ef4444" }}>{error}</div>}

      <div className="grid grid-3 kpi-grid">
        <div className="kpi"><div className="lbl">Matched to payments</div><div className="num">{count("MATCHED")}</div></div>
        <div className="kpi"><div className="lbl">Classified by HR</div><div className="num">{count("CLASSIFIED")}</div></div>
        <div className="kpi"><div className="lbl">To resolve</div><div className="num">{count("UNMATCHED")}</div></div>
      </div>

      <div className="card" style={{ overflowX: "auto" }}>
        <p className="muted">{show === "all" ? <a href={`/statements/${id}`}>Hide money-in rows</a> : <a href={`/statements/${id}?show=all`}>Show money-in rows ({count("CREDIT")})</a>}</p>
        <table>
          <thead><tr><th>Date</th><th>Narration</th><th style={{ textAlign: "right" }}>Debit</th><th style={{ textAlign: "right" }}>Credit</th><th>Status</th></tr></thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.id}>
                <td>{t.date}</td>
                <td>{t.description}{t.reference && <div className="muted">{t.reference}</div>}</td>
                <td style={{ textAlign: "right" }}>{t.debitPaise ? formatINR(t.debitPaise) : ""}</td>
                <td style={{ textAlign: "right" }}>{t.creditPaise ? formatINR(t.creditPaise) : ""}</td>
                <td>
                  {t.status === "MATCHED" && t.payment && (
                    <div>
                      <span className="badge green">Matched{t.matchedBy === "MANUAL" ? " (by HR)" : t.matchedBy === "REFERENCE" ? " (UTR)" : " (amount + date)"}</span>{" "}
                      <a href={`/invoices/${t.payment.submissionId}`}>{t.payment.submission.reference ?? "invoice"}</a> · {t.payment.submission.vendor?.name ?? t.payment.submission.extracted?.vendorName}
                      <form action={resetTxn} style={{ display: "inline", marginLeft: 8 }}><input type="hidden" name="txnId" value={t.id} /><button className="btn secondary" type="submit">Unlink</button></form>
                    </div>
                  )}
                  {t.status === "CLASSIFIED" && (
                    <div>
                      <span className="badge">{t.classification}</span> {t.note && <span className="muted">{t.note}</span>}
                      <form action={resetTxn} style={{ display: "inline", marginLeft: 8 }}><input type="hidden" name="txnId" value={t.id} /><button className="btn secondary" type="submit">Undo</button></form>
                    </div>
                  )}
                  {t.status === "CREDIT" && <span className="muted">Money in</span>}
                  {t.status === "UNMATCHED" && (
                    <div style={{ display: "grid", gap: 6, minWidth: 280 }}>
                      <span className="badge amber">Needs HR</span>
                      <form action={linkTxn} style={{ display: "flex", gap: 6 }}>
                        <input type="hidden" name="txnId" value={t.id} />
                        <select name="paymentId" defaultValue="" style={{ flex: 1 }}>
                          <option value="">Link to a payment…</option>
                          {free.filter((p) => p.cashPaise === t.debitPaise).map((p) => <option key={p.id} value={p.id}>{label(p)}</option>)}
                          {free.filter((p) => p.cashPaise !== t.debitPaise).map((p) => <option key={p.id} value={p.id}>{label(p)}</option>)}
                        </select>
                        <button className="btn" type="submit">Link</button>
                      </form>
                      <form action={classifyTxn} style={{ display: "flex", gap: 6 }}>
                        <input type="hidden" name="txnId" value={t.id} />
                        <select name="classification" defaultValue="" style={{ flex: "12 1 0", minWidth: 0 }}>
                          <option value="">Categorize</option>
                          {TXN_CLASSES.map((c) => <option key={c} value={c}>{c}</option>)}
                        </select>
                        <input name="note" placeholder="Note (optional)" style={{ flex: "8 1 0", minWidth: 0 }} />
                        <button className="btn secondary" type="submit">Save</button>
                      </form>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
