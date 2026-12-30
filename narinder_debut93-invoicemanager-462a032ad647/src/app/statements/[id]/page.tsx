import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { TransactionTable } from "./TransactionTable";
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
  const count = (st: string) => statement.txns.filter((t) => t.status === st).length;
  const rows = show === "all" ? statement.txns : statement.txns.filter((t) => t.status !== "CREDIT");
  const payments = free.map((payment) => ({
    id: payment.id,
    paidOn: payment.paidAt.toISOString().slice(0, 10),
    vendorName: payment.submission.vendor?.name ?? payment.submission.extracted?.vendorName ?? "?",
    invoiceReference: payment.submission.reference ?? "",
    cashPaise: payment.cashPaise,
    paymentReference: payment.reference,
  }));
  const transactions = rows.map((txn) => ({
    id: txn.id,
    date: txn.date,
    description: txn.description,
    reference: txn.reference,
    debitPaise: txn.debitPaise,
    creditPaise: txn.creditPaise,
    status: txn.status,
    classification: txn.classification,
    note: txn.note,
    matchedBy: txn.matchedBy,
    payment: txn.payment ? {
      submissionId: txn.payment.submissionId,
      invoiceReference: txn.payment.submission.reference,
      vendorName: txn.payment.submission.vendor?.name ?? txn.payment.submission.extracted?.vendorName ?? null,
    } : null,
  }));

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

      <div className="card statement-table-card">
        <div className="statement-table-heading">
          <h2>Transactions</h2>
          {show === "all"
            ? <a href={`/statements/${id}`}>Hide money-in rows</a>
            : <a href={`/statements/${id}?show=all`}>Show money-in rows ({count("CREDIT")})</a>}
        </div>
        <TransactionTable transactions={transactions} payments={payments} />
      </div>
    </div>
  );
}
