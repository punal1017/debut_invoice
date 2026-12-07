# Invoice & TDS Automation — Design Spec

**Date:** 2026-09-18
**Owner:** Debut Infotech (HR Operations)
**Status:** Draft for review

## 1. Problem

Vendor invoices and employee reimbursement claims arrive informally in a
WhatsApp group. Approval by the director (Daljit Singh) happens as chat
messages, so there is no structured record of what was approved, by whom,
or when. After approval, HR manually reconstructs TDS details (section,
rate, deduction, PAN/GST checks) for every invoice — the single biggest
time sink. There is no accounting system today; tracking is ad-hoc in
spreadsheets.

## 2. Goals

- Give every invoice/reimbursement a **structured, auditable record** from
  submission through approval to "ready to pay."
- **Automate TDS**: extract vendor tax data and suggest the correct TDS
  section + rate for HR to confirm.
- Keep approval **low-friction** for a busy director.
- Produce clean **exports** (payment list + TDS report) HR can act on.

### Non-goals (YAGNI — explicitly out of scope for v1)

- Executing or triggering actual bank payments (system stops at an
  approved, TDS-computed "ready to pay" record).
- WhatsApp Business API integration (deferred to Phase 2 — see §10).
- Full accounting / ledger / GST-return filing.
- Multi-company / multi-tenant support.

## 2a. Portal & Notifications (added 2026-09-21)

Single role-based portal with enforced login:
- **Uploader (SUBMITTER)** — uploads only; sees only their own submissions (`/my`).
- **HR** — sees everything (`/records`), reviews, confirms, exports.
- **Approver** — sees only the approvals queue (`/approvals`); approves in-portal
  **or** via emailed magic link.
- **Admin** — superset.

Every page and every mutating action is guarded by `requireUser(roles)`, which
redirects anonymous users to `/login` and wrong-role users to their own home.

Notifications (so nothing is missed): the in-app per-role queues are the primary
safety net; email nudges go to HR on new upload and to the approver on
send-for-approval. WhatsApp (send + forward-to-number intake) is Phase 2 — the
official API cannot read the existing WhatsApp *group*, only a dedicated number.

## 3. Users & Roles

| Role | Who | Can do |
|---|---|---|
| **Submitter** | Any employee / HR uploading on a vendor's behalf | Upload invoice or reimbursement claim, view own submissions |
| **HR / Finance** | HR team | Review AI extraction, correct fields, confirm TDS, route for approval, export |
| **Approver** | Daljit Singh (and any director) | Approve / reject via a one-tap link |
| **Admin** | System owner | Manage users, TDS rules |

## 4. Core Workflow (state machine)

```
DRAFT ─(submit)→ EXTRACTING ─(AI done)→ PENDING_HR_REVIEW
   ─(HR confirms fields + TDS)→ PENDING_APPROVAL
   ─(approver approves)→ APPROVED → READY_TO_PAY
   ─(approver rejects)→ REJECTED
   ─(HR sends back)→ PENDING_HR_REVIEW
```

Every transition is written to an **audit log** (who, when, from→to,
note). Nothing is deletable; rejected/cancelled items are retained.

## 5. Components (each independently testable)

1. **Intake / Upload** — web form: file (image or PDF), submission type
   (`VENDOR_INVOICE` | `REIMBURSEMENT`), and for reimbursement, who paid
   and who to reimburse. Files stored on disk (server filesystem) with a
   DB row holding the path + metadata. Accepts JPG/PNG/PDF, max ~10 MB.

2. **Extraction service** — takes the uploaded file, calls the Anthropic
   Claude vision model, and returns a structured object:
   vendor name, vendor PAN, vendor GSTIN, invoice number, invoice date,
   taxable value, GST amount, total, currency, a guess at nature of
   expense (e.g. professional fees, contractor, rent, commission), and a
   confidence flag per field. Runs async; result populates the record and
   moves it to `PENDING_HR_REVIEW`. On failure the record is flagged for
   fully manual entry (never silently lost).

3. **TDS engine** — a rules module (pure, unit-tested, no I/O) that takes
   the confirmed nature of expense + amount + whether a valid PAN is
   present, and returns a **suggested** TDS section, rate, and computed
   deduction. Encodes common sections (194C contractor, 194J professional/
   technical, 194H commission, 194I rent, 194Q purchase) and the
   **no-PAN → 20%** rule (194A/206AA). Rates live in an editable config
   table, not hardcoded, so HR/Admin can update when budgets change.
   Output is always a **suggestion HR confirms** — the engine never
   finalises TDS on its own.

4. **Review UI (HR)** — shows the invoice image side-by-side with the
   extracted fields, all editable, with the TDS suggestion pre-filled.
   HR corrects, confirms, and routes to approval.

5. **Approval** — approver receives an email (and later WhatsApp) with a
   **magic link** to a single approve/reject screen showing the summary +
   invoice image + TDS. One tap records the decision. HR users can also
   approve from within the app if they hold the Approver role.

6. **Records & Export** — list with filters (status, type, date, vendor),
   detail view, and CSV exports: a **payment list** (payee, amount, net
   of TDS) and a **TDS report** (vendor, PAN, section, rate, deducted).

7. **Auth** — email+password for Submitter/HR/Admin (bcrypt-hashed, role
   on the user row); passwordless **magic link** (short-lived signed
   token) for approvers.

## 6. Data Model (Prisma, PostgreSQL)

- **User**: id, email, name, passwordHash?, role, createdAt.
- **Submission**: id, type, status, submitterId, filePath, fileMime,
  createdAt, updatedAt.
- **ExtractedData**: submissionId (1:1), vendorName, vendorPan, vendorGstin,
  invoiceNumber, invoiceDate, taxableValue, gstAmount, totalAmount,
  currency, natureOfExpense, rawModelJson, perFieldConfidence.
- **Reimbursement**: submissionId (1:1), paidByUserId, payeeName,
  payeeBankHint, reason.
- **TdsAssessment**: submissionId (1:1), section, ratePercent,
  deductibleBase, tdsAmount, netPayable, panPresent, confirmedByUserId,
  isSuggestionOnly.
- **TdsRule**: id, natureOfExpense, section, ratePercent, thresholdAnnual,
  active. (Editable config feeding the TDS engine.)
- **ApprovalToken**: id, submissionId, tokenHash, expiresAt, usedAt.
- **AuditLog**: id, submissionId, actorId?, fromStatus, toStatus, note,
  createdAt.

## 7. Tech Stack

- **App:** Next.js (TypeScript) — App Router; React UI + API route
  handlers in one deployable.
- **DB/ORM:** PostgreSQL + Prisma (SQLite fallback for quick local start).
- **AI:** OpenAI vision model (default `gpt-4o`, set via `OPENAI_MODEL`) via
  the official `openai` SDK. Extraction sits behind a provider-neutral
  `VisionCompleter` interface, so the provider can be swapped without
  touching any caller.
- **Email:** SMTP (nodemailer) for magic links + notifications.
- **File storage:** local server filesystem in v1 (single dev server);
  path abstracted so object storage can replace it later.

## 8. Error Handling

- Extraction failure → record flagged `needs manual entry`, HR notified;
  the record is never dropped.
- Low per-field confidence → field visibly highlighted in review UI.
- Missing/invalid PAN → TDS engine applies the 20% rule and flags it.
- Magic-link token: single-use, time-limited; reused/expired token shows a
  clear "request a new link" screen.
- All money handled as integer minor units (paise) to avoid float drift.

## 9. Testing Strategy

- **TDS engine:** pure unit tests covering each section, the no-PAN 20%
  rule, threshold edge cases, and rounding — this is the correctness-
  critical core and gets the most tests.
- **State machine:** unit tests that only legal transitions are allowed.
- **Extraction service:** tested against saved sample invoice files with
  the model call mocked, plus a small number of live-call smoke tests.
- **API routes & auth:** integration tests for upload, review-confirm,
  approve/reject, and magic-link validity.
- **Money math:** property tests that net + TDS reconciles to gross.

## 10. Phasing

- **Phase 1 (this spec):** upload form → extraction → HR review → TDS
  suggestion → magic-link approval → records + CSV export. Runs entirely
  on the existing dev server, no external messaging cost.
- **Phase 2 (later):** WhatsApp Business API notification layer — a
  dedicated number sends the approver a utility-template message with the
  approve link (~₹0.12/message). Additive; core is unchanged.

## 11. Rough Estimate

- Running cost (Phase 1): AI extraction ~₹150–600/month at 50–200 invoices;
  hosting on existing dev server ≈ ₹0. Total well under ₹1,000/month.
- Build: solid MVP in ~2–3 weeks of focused work; a usable upload+extract
  slice sooner.
