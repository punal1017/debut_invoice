# Partial approvals & payments — design (Batch 2)

**Status:** approved by product owner in chat (sections 1–3), 2026-10-12.
**Builds on:** Batch 1 (categories, references, approver uploads) — branch `batch1-intake-tweaks`.

## Goal
An invoice can be approved and paid in parts. Management's example: a ₹10 lakh
invoice, ₹2 lakh approved and paid now, the rest approved and paid later.

## Decisions taken
- Approver (Daljit) or Admin may approve **any amount up to the invoice value, in one or
  several approvals**; HR may pay **only up to the approved total**. HR cannot approve.
- Part-payment TDS is **proportional** per payment (rule A). The rule lives in one pure
  function (`tdsForPayment`) so the CA can switch it to "all upfront" without a rewrite.
- Only Approver/Admin may **close an invoice short** (written reason, audited). HR may not.

## Money rules (all integer paise)
- One unit everywhere: **invoice value** = taxable value + GST (= assessed net payable + TDS).
- Approval: amount, approver, when, via (PORTAL | LINK | AUTO | MIGRATED).
- Payment: `gross` (invoice value settled), `tds`, `cash` = gross − tds, method, UTR, paid on, recorded by.
- Invariants: Σ approvals ≤ invoice value; Σ payment gross ≤ Σ approvals.
- TDS per payment = round(totalTds × gross ÷ invoiceValue), exact (BigInt), half-up.
  The payment that settles the invoice takes the remaining TDS, so Σ per-payment TDS = total TDS.
- Balances: *still to approve* = value − Σ approvals; *approved, unpaid* = Σ approvals − Σ payments.

## Statuses and flow
PENDING_APPROVAL → (approve amount) → APPROVED → READY_TO_PAY → payment:
- fully paid → PAID; all approved paid but value remains → PARTLY_PAID; else stays READY_TO_PAY.
- PARTLY_PAID → HR "Request approval for the balance" → PENDING_APPROVAL (approver emailed a fresh link).
- Reject: nothing approved yet → REJECTED (as today); something already approved → CLOSED.
- PARTLY_PAID → CLOSED by Approver/Admin ("close short") with a reason.
- PAID, CLOSED, REJECTED are final. An Approver's own upload auto-approves the full value (AUTO).

## Data model (additive)
`Approval`, `Payment` tables; `Submission.closedAt/closedById/closedReason`.
Old `paidAt/paymentRef/paymentMethod/amountPaidPaise` columns stay but are no longer written.
Writes happen in a transaction holding a row lock on the submission, so two people acting at
once cannot over-approve or over-pay.

## Screens, reports, emails
- Approval page (portal + email link): approved / paid / still-to-approve, an amount box
  (default = balance, capped), **Approve this amount** / **Reject the balance**.
- Payments page: approved-unpaid per invoice; amount (default = all, capped), method, UTR; live
  "TDS ₹X · cash to send ₹Y"; history = one row per payment.
- New invoice detail page (`/invoices/[id]`, HR/Approver/Admin): amounts, balances, approvals,
  payments, audit trail, and the role-gated actions (request balance approval / close short).
- Dashboard and lists use payment records; new statuses and paid/balance columns.
- Exports: payments CSV = one row per payment (with balance after); TDS CSV = TDS per payment by date.
- Paid email on every payment, with the remaining balances.

## Migration (idempotent, runs on container start)
Approved/ready/paid invoices get one MIGRATED approval for the full value; paid invoices get one
MIGRATED payment using the *assessed* TDS (so invoices paid before the GST fix are not carried
forward with the wrong cash figure).

## Testing
Pure unit tests for TDS split, validation, balances and status outcomes (including
randomised splits proving Σ TDS = total). Live checks on a local Postgres stack: full partial
flow through the UI, and two simultaneous payments proving only one succeeds.

## Out of scope / open
- CA to confirm proportional TDS (rule A). Ledger and reports by month/year/vendor are Batch 3.
- Rolling back to the previous image would hide payments recorded in the new tables.
