import { formatINR } from "@/lib/money";

/** The invoice's money at a glance, shown to whoever is deciding an approval. */
export function ApprovalSummary(props: {
  valuePaise: number;
  approvedPaise: number;
  paidGrossPaise: number;
  toApprovePaise: number;
  totalTdsPaise: number;
}) {
  return (
    <table style={{ maxWidth: 380 }}>
      <tbody>
        <tr><td>Invoice value (taxable + GST)</td><td style={{ textAlign: "right" }}>{formatINR(props.valuePaise)}</td></tr>
        <tr><td className="muted">Total TDS on the invoice</td><td className="muted" style={{ textAlign: "right" }}>{formatINR(props.totalTdsPaise)}</td></tr>
        <tr><td>Already approved</td><td style={{ textAlign: "right" }}>{formatINR(props.approvedPaise)}</td></tr>
        <tr><td>Already paid</td><td style={{ textAlign: "right" }}>{formatINR(props.paidGrossPaise)}</td></tr>
        <tr><td><strong>Still to approve</strong></td><td style={{ textAlign: "right" }}><strong>{formatINR(props.toApprovePaise)}</strong></td></tr>
      </tbody>
    </table>
  );
}
