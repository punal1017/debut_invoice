import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { uploadStatement } from "@/app/actions";
import { SubmitButton } from "@/app/SubmitButton";
import { BANK_NAMES } from "@/lib/banks";

export const dynamic = "force-dynamic";

export default async function StatementsPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await requireUser(["HR", "ADMIN"]);
  const { error } = await searchParams;
  const statements = await prisma.bankStatement.findMany({ orderBy: { createdAt: "desc" }, include: { txns: { select: { status: true } } }, take: 50 });

  return (
    <div>
      <div className="pageheader">
        <h1>Bank statements</h1>
        <div className="sub">Upload a statement (CSV) to tie each payment to the bank. Debits are matched to recorded payments automatically; anything unclear is left for you to link or classify. Nothing leaves this server.</div>
      </div>
      {error && <div className="card" style={{ background: "#fee2e2", borderColor: "#ef4444" }}>{error}</div>}

      <div className="card">
        <h2>Upload a statement</h2>
        <form action={uploadStatement} className="statement-upload-form">
          <div className="statement-upload-field">
            <label htmlFor="bankName">Bank</label>
            <select id="bankName" name="bankName" defaultValue="" required>
              <option value="" disabled>Select a bank…</option>
              {BANK_NAMES.map((bank) => <option key={bank} value={bank}>{bank}</option>)}
            </select>
          </div>
          <div className="statement-upload-field">
            <label htmlFor="statementFile">Statement file</label>
            <input id="statementFile" type="file" name="file" accept=".csv,text/csv" required />
            <p className="muted">Download it from net banking as CSV. It needs Date and Withdrawal/Debit (and Deposit/Credit) columns; a narration and reference/UTR column help matching. For Excel files, use Save As → CSV.</p>
          </div>
          <SubmitButton pendingText="Reading…">Upload &amp; match</SubmitButton>
        </form>
      </div>

      <div className="card" style={{ overflowX: "auto" }}>
        <h2>Uploaded statements</h2>
        <table>
          <thead><tr><th>Uploaded</th><th>Bank</th><th>File</th><th>Transactions</th><th>Matched</th><th>Classified</th><th>To resolve</th></tr></thead>
          <tbody>
            {statements.length === 0 && <tr><td colSpan={7} className="muted">No statements yet.</td></tr>}
            {statements.map((s) => {
              const n = (st: string) => s.txns.filter((t) => t.status === st).length;
              return (
                <tr key={s.id}>
                  <td>{s.createdAt.toISOString().slice(0, 10)}</td>
                  <td>{s.bankName}</td>
                  <td><a href={`/statements/${s.id}`}>{s.filename}</a></td>
                  <td>{s.txns.length}</td>
                  <td>{n("MATCHED")}</td>
                  <td>{n("CLASSIFIED")}</td>
                  <td>{n("UNMATCHED") > 0 ? <span className="badge amber">{n("UNMATCHED")}</span> : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
