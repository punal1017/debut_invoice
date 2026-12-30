"use client";

import { useEffect, useRef, useState } from "react";
import { classifyTxn, linkTxn, resetTxn } from "@/app/actions";
import { SubmitButton } from "@/app/SubmitButton";
import { formatINR } from "@/lib/money";
import { TXN_CLASSES } from "@/lib/statement-classes";

type PaymentOption = {
  id: string;
  paidOn: string;
  vendorName: string;
  invoiceReference: string;
  cashPaise: number;
  paymentReference: string | null;
};

type Transaction = {
  id: string;
  date: string;
  description: string;
  reference: string;
  debitPaise: number;
  creditPaise: number;
  status: string;
  classification: string | null;
  note: string | null;
  matchedBy: string | null;
  payment: {
    submissionId: string;
    invoiceReference: string | null;
    vendorName: string | null;
  } | null;
};

function ReviewDialog({
  transaction,
  payments,
  onClose,
}: {
  transaction: Transaction;
  payments: PaymentOption[];
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<"link" | "categorize">("link");

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const orderedPayments = [
    ...payments.filter((payment) => payment.cashPaise === transaction.debitPaise),
    ...payments.filter((payment) => payment.cashPaise !== transaction.debitPaise),
  ];

  return (
    <dialog
      ref={dialogRef}
      className="statement-review-dialog"
      aria-labelledby="statement-review-title"
      onClose={onClose}
    >
      <div className="statement-review-header">
        <div>
          <h2 id="statement-review-title">Review transaction</h2>
          <p className="muted">Choose how this bank transaction should be recorded.</p>
        </div>
      </div>

      <div className="statement-review-summary">
        <div>
          <span className="statement-review-label">Date</span>
          <strong>{transaction.date}</strong>
        </div>
        <div>
          <span className="statement-review-label">Amount</span>
          <strong>{formatINR(transaction.debitPaise || transaction.creditPaise)}</strong>
        </div>
        <div className="statement-review-wide">
          <span className="statement-review-label">Narration</span>
          <strong>{transaction.description}</strong>
        </div>
        <div className="statement-review-wide">
          <span className="statement-review-label">Reference</span>
          <strong>{transaction.reference || "—"}</strong>
        </div>
      </div>

      <div className="statement-review-body">
        <div className="statement-review-choices" role="group" aria-label="Transaction action">
          <button
            type="button"
            className={`statement-review-choice${mode === "link" ? " selected" : ""}`}
            aria-pressed={mode === "link"}
            onClick={() => setMode("link")}
          >
            <strong>Link Payment</strong>
            <span>Match with a recorded payment</span>
          </button>
          <button
            type="button"
            className={`statement-review-choice${mode === "categorize" ? " selected" : ""}`}
            aria-pressed={mode === "categorize"}
            onClick={() => setMode("categorize")}
          >
            <strong>Categorize</strong>
            <span>Record as an expense</span>
          </button>
        </div>

        <form action={mode === "link" ? linkTxn : classifyTxn} className="statement-review-form">
          <input type="hidden" name="txnId" value={transaction.id} />
          {mode === "link" ? (
            <div>
              <label htmlFor={`payment-${transaction.id}`}>Recorded payment</label>
              <select id={`payment-${transaction.id}`} name="paymentId" defaultValue="" required>
                <option value="" disabled>Select a payment…</option>
                {orderedPayments.map((payment) => (
                  <option key={payment.id} value={payment.id}>
                    {payment.paidOn} · {payment.vendorName} · {payment.invoiceReference} · {formatINR(payment.cashPaise)}
                    {payment.paymentReference ? ` · ${payment.paymentReference}` : ""}
                  </option>
                ))}
              </select>
              {orderedPayments.length === 0 && <p className="statement-review-help">There are no unlinked payments available.</p>}
            </div>
          ) : (
            <>
              <div>
                <label htmlFor={`classification-${transaction.id}`}>Expense category</label>
                <select id={`classification-${transaction.id}`} name="classification" defaultValue="" required>
                  <option value="" disabled>Select a category…</option>
                  {TXN_CLASSES.map((classification) => (
                    <option key={classification} value={classification}>{classification}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor={`note-${transaction.id}`}>Note <span className="muted">(optional)</span></label>
                <input id={`note-${transaction.id}`} name="note" maxLength={200} placeholder="Add context for this expense" />
              </div>
            </>
          )}

          <div className="statement-review-footer">
            <button type="button" className="secondary" onClick={() => dialogRef.current?.close()}>Cancel</button>
            <SubmitButton pendingText="Saving…">Save</SubmitButton>
          </div>
        </form>
      </div>
    </dialog>
  );
}

export function TransactionTable({
  transactions,
  payments,
}: {
  transactions: Transaction[];
  payments: PaymentOption[];
}) {
  const [reviewing, setReviewing] = useState<Transaction | null>(null);

  useEffect(() => {
    if (reviewing && transactions.find((transaction) => transaction.id === reviewing.id)?.status !== "UNMATCHED") {
      setReviewing(null);
    }
  }, [reviewing, transactions]);

  return (
    <>
      <div className="table-scroll">
        <table className="statement-txn-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Narration</th>
              <th className="statement-amount">Debit</th>
              <th className="statement-amount">Credit</th>
              <th>Status</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {transactions.length === 0 && (
              <tr><td colSpan={6} className="muted">No transactions to show.</td></tr>
            )}
            {transactions.map((transaction) => (
              <tr key={transaction.id}>
                <td className="statement-date">{transaction.date}</td>
                <td className="statement-narration">
                  <div>{transaction.description}</div>
                  {transaction.reference && <div className="statement-reference">Ref: {transaction.reference}</div>}
                </td>
                <td className="statement-amount">{transaction.debitPaise ? formatINR(transaction.debitPaise) : "—"}</td>
                <td className="statement-amount">{transaction.creditPaise ? formatINR(transaction.creditPaise) : "—"}</td>
                <td>
                  {transaction.status === "MATCHED" && (
                    <div className="statement-status-detail">
                      <span className="badge green">
                        {transaction.matchedBy === "MANUAL"
                          ? "Matched (by HR)"
                          : transaction.matchedBy === "REFERENCE"
                            ? "Matched (UTR)"
                            : "Matched (amount + date)"}
                      </span>
                      {transaction.payment && (
                        <a href={`/invoices/${transaction.payment.submissionId}`}>
                          {transaction.payment.invoiceReference ?? "invoice"} · {transaction.payment.vendorName}
                        </a>
                      )}
                    </div>
                  )}
                  {transaction.status === "CLASSIFIED" && (
                    <div className="statement-status-detail">
                      <span className="badge gray">{transaction.classification}</span>
                      {transaction.note && <span className="statement-reference">{transaction.note}</span>}
                    </div>
                  )}
                  {transaction.status === "UNMATCHED" && <span className="badge amber">Needs review</span>}
                  {transaction.status === "CREDIT" && <span className="badge blue">Money in</span>}
                </td>
                <td className="statement-action">
                  {transaction.status === "UNMATCHED" && (
                    <button type="button" className="secondary" onClick={() => setReviewing(transaction)}>Review</button>
                  )}
                  {(transaction.status === "MATCHED" || transaction.status === "CLASSIFIED") && (
                    <form action={resetTxn}>
                      <input type="hidden" name="txnId" value={transaction.id} />
                      <button type="submit" className="ghost">
                        {transaction.status === "MATCHED" ? "Unlink" : "Undo"}
                      </button>
                    </form>
                  )}
                  {transaction.status === "CREDIT" && <span className="muted">—</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {reviewing && (
        <ReviewDialog
          key={reviewing.id}
          transaction={reviewing}
          payments={payments}
          onClose={() => setReviewing(null)}
        />
      )}
    </>
  );
}
