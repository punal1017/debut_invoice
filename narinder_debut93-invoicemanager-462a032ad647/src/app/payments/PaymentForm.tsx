"use client";

import { useState } from "react";
import { recordPaymentAction } from "@/app/actions";
import { SubmitButton } from "@/app/SubmitButton";
import { paymentSplit } from "@/lib/payments/rules";
import { formatINR, toPaise } from "@/lib/money";

/**
 * Record a payment. The "TDS · cash to send" line is worked out with the very
 * same function the server uses, so HR sees the exact figure before saving.
 */
export function PaymentForm(props: {
  submissionId: string;
  totalTdsPaise: number;
  valuePaise: number;
  paidGrossPaise: number;
  paidTdsPaise: number;
  approvedUnpaidPaise: number;
}) {
  const [rupees, setRupees] = useState(String(props.approvedUnpaidPaise / 100));

  const grossPaise = toPaise(Number(rupees));
  const valid = Number.isFinite(grossPaise) && grossPaise > 0 && grossPaise <= props.approvedUnpaidPaise;
  const split = valid
    ? paymentSplit({
        totalTdsPaise: props.totalTdsPaise,
        invoiceValuePaise: props.valuePaise,
        paidGrossSoFarPaise: props.paidGrossPaise,
        paidTdsSoFarPaise: props.paidTdsPaise,
        grossPaise,
      })
    : null;

  return (
    <form action={recordPaymentAction}>
      <input type="hidden" name="submissionId" value={props.submissionId} />
      <label>Invoice value to pay now (₹)</label>
      <input
        name="amountRupees"
        type="number"
        step="0.01"
        min="0.01"
        max={props.approvedUnpaidPaise / 100}
        value={rupees}
        onChange={(e) => setRupees(e.target.value)}
        required
      />
      <div className="muted" style={{ marginTop: 6, minHeight: 20 }}>
        {split ? (
          <>TDS on this payment <strong>{formatINR(split.tdsPaise)}</strong> · cash to send <strong>{formatINR(split.cashPaise)}</strong></>
        ) : (
          <>Enter an amount up to {formatINR(props.approvedUnpaidPaise)}.</>
        )}
      </div>
      <div className="row2">
        <div>
          <label>Method</label>
          <select name="paymentMethod" defaultValue="NEFT">
            <option>NEFT</option><option>UPI</option><option>Cheque</option><option>Cash</option><option>Other</option>
          </select>
        </div>
        <div>
          <label>Reference</label>
          <input name="paymentRef" placeholder="UTR / cheque no." />
        </div>
      </div>
      <div style={{ marginTop: 10 }}>
        <SubmitButton pendingText="Recording…">Record payment</SubmitButton>
      </div>
    </form>
  );
}
