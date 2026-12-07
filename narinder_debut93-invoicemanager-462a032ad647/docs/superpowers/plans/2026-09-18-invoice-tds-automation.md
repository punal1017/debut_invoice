# Invoice & TDS Automation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a web app where invoices/reimbursements are uploaded, AI-extracted, TDS-suggested, HR-reviewed, and director-approved, producing an auditable "ready to pay" record with CSV exports.

**Architecture:** Single Next.js (TypeScript, App Router) app on the existing dev server. API route handlers back a React UI. PostgreSQL via Prisma (SQLite fallback). Claude vision extracts invoice fields; a pure TDS rules engine suggests section/rate. Auth is password (HR/Admin) + magic link (approver).

**Tech Stack:** Next.js 15, TypeScript, Prisma, PostgreSQL/SQLite, Anthropic SDK, Vitest, nodemailer, Tailwind CSS.

**Spec:** `docs/superpowers/specs/2026-09-18-invoice-tds-automation-design.md`

## Global Constraints

- All money stored as **integer paise** (never floats).
- TDS engine is **pure** (no I/O) and **suggestion-only**; HR confirms.
- No record is ever hard-deleted; state changes append to `AuditLog`.
- TDS rates come from the `TdsRule` table, never hardcoded in logic.
- Tests use Vitest; run with `npm test`.

---

## File Structure

- `src/lib/money.ts` — paise helpers.
- `src/lib/tds/engine.ts` — pure TDS suggestion engine.
- `src/lib/tds/rules.ts` — default rule seed data + types.
- `src/lib/workflow/status.ts` — status enum + legal transition map.
- `src/lib/extraction/schema.ts` — extracted-data zod schema.
- `src/lib/extraction/claude.ts` — Claude vision call.
- `prisma/schema.prisma` — data model.
- `src/app/**` — UI + API routes (upload, review, approve, export).
- `tests/**` — Vitest tests mirroring `src/lib`.

---

### Task 1: Project scaffold

**Files:** Create `package.json`, `tsconfig.json`, `vitest.config.ts`, `.env.example`, `next.config.ts`, `src/app/layout.tsx`, `src/app/page.tsx`.

- [ ] Step 1: Scaffold Next.js + TS app (`npx create-next-app`), add Prisma, Anthropic SDK, zod, nodemailer, Vitest.
- [ ] Step 2: Add `vitest.config.ts` and an `npm test` script.
- [ ] Step 3: Write a trivial `tests/smoke.test.ts` asserting `1+1===2`; run `npm test`; expect PASS.
- [ ] Step 4: Commit.

### Task 2: Money helpers (paise)

**Files:** Create `src/lib/money.ts`, `tests/money.test.ts`.

**Produces:** `toPaise(rupees: number): number`, `fromPaise(paise: number): number`, `formatINR(paise: number): string`.

- [ ] Step 1: Write failing tests: `toPaise(1234.56)===123456`, `fromPaise(123456)===1234.56`, `formatINR(123456)==="₹1,234.56"`, rounding of `toPaise(0.1+0.2)`.
- [ ] Step 2: Run — expect FAIL.
- [ ] Step 3: Implement with `Math.round(rupees*100)` and `Intl.NumberFormat('en-IN')`.
- [ ] Step 4: Run — expect PASS. Commit.

### Task 3: TDS engine (correctness core)

**Files:** Create `src/lib/tds/rules.ts`, `src/lib/tds/engine.ts`, `tests/tds.test.ts`.

**Interfaces / Produces:**
```ts
type TdsRule = { natureOfExpense: string; section: string; ratePercent: number; thresholdAnnual: number };
type TdsInput = { natureOfExpense: string; amountPaise: number; panPresent: boolean; rules: TdsRule[] };
type TdsSuggestion = { section: string; ratePercent: number; deductibleBasePaise: number; tdsAmountPaise: number; netPayablePaise: number; flags: string[]; isSuggestionOnly: true };
function suggestTds(input: TdsInput): TdsSuggestion;
```

- [ ] Step 1: Failing tests:
  - 194J professional, ₹100000, PAN present → 10% → tds ₹10000, net ₹90000.
  - 194C contractor, PAN present → 2%.
  - 194H commission → 5%; 194I rent → 10%.
  - **No PAN** on any nature → rate forced to 20%, flag `NO_PAN_20PCT`.
  - Unknown nature → flag `UNKNOWN_NATURE`, rate 0, tds 0 (needs manual).
  - Amount below rule threshold → flag `BELOW_THRESHOLD` (still suggests, HR decides).
- [ ] Step 2: Run — expect FAIL.
- [ ] Step 3: Implement `suggestTds` as a pure function; look up rule by nature, apply no-PAN override, compute on paise with integer rounding, always set `isSuggestionOnly:true`.
- [ ] Step 4: Run — expect PASS. Commit.

### Task 4: Workflow status machine

**Files:** Create `src/lib/workflow/status.ts`, `tests/status.test.ts`.

**Produces:** `Status` union, `canTransition(from, to): boolean`, `LEGAL_TRANSITIONS` map (per spec §4).

- [ ] Step 1: Failing tests: `DRAFT→EXTRACTING` legal; `EXTRACTING→PENDING_HR_REVIEW` legal; `PENDING_HR_REVIEW→PENDING_APPROVAL` legal; `PENDING_APPROVAL→APPROVED` and `→REJECTED` legal; `APPROVED→READY_TO_PAY` legal; illegal e.g. `DRAFT→APPROVED` false.
- [ ] Step 2: Run — expect FAIL.
- [ ] Step 3: Implement map + `canTransition`.
- [ ] Step 4: Run — expect PASS. Commit.

### Task 5: Prisma schema + migration

**Files:** Create `prisma/schema.prisma`, `prisma/seed.ts`.

- [ ] Step 1: Model User, Submission, ExtractedData, Reimbursement, TdsAssessment, TdsRule, ApprovalToken, AuditLog per spec §6 (money fields as Int paise).
- [ ] Step 2: `prisma migrate dev`; seed default `TdsRule` rows (194C/J/H/I/Q) + no-PAN note.
- [ ] Step 3: Write `tests/db.test.ts` creating a Submission + ExtractedData against a test DB; expect PASS.
- [ ] Step 4: Commit.

### Task 6: Extraction schema + Claude call

**Files:** Create `src/lib/extraction/schema.ts`, `src/lib/extraction/claude.ts`, `tests/extraction.test.ts`.

**Produces:** `ExtractedInvoice` zod schema; `extractInvoice(fileBuffer, mime): Promise<ExtractedInvoice>`.

- [ ] Step 1: Define zod schema (vendorName, vendorPan, vendorGstin, invoiceNumber, invoiceDate, taxableValuePaise, gstAmountPaise, totalAmountPaise, natureOfExpense, perFieldConfidence).
- [ ] Step 2: Failing test: schema rejects malformed JSON, accepts a valid sample object.
- [ ] Step 3: Implement `extractInvoice` calling the Anthropic vision model (model id per current `claude-api` reference), forcing JSON output, validating with the schema. Mock the SDK in tests.
- [ ] Step 4: Run — expect PASS. Commit.

### Task 7: Upload API + form

**Files:** Create `src/app/upload/page.tsx`, `src/app/api/submissions/route.ts`, `src/lib/storage.ts`.

- [ ] Step 1: `storage.ts` saves buffer to `uploads/` returns path (abstracted).
- [ ] Step 2: POST handler: accept file + type (+ reimbursement fields), store, create Submission (`EXTRACTING`), kick extraction, write AuditLog.
- [ ] Step 3: Integration test for POST creating a row (extraction mocked).
- [ ] Step 4: Minimal upload form UI. Commit.

### Task 8: HR review + TDS confirm

**Files:** Create `src/app/review/[id]/page.tsx`, `src/app/api/submissions/[id]/confirm/route.ts`.

- [ ] Step 1: Review page shows image + editable extracted fields + `suggestTds` result.
- [ ] Step 2: Confirm handler validates, writes `TdsAssessment`, transitions to `PENDING_APPROVAL`, AuditLog.
- [ ] Step 3: Integration test for confirm transition. Commit.

### Task 9: Auth (password + magic link)

**Files:** Create `src/lib/auth.ts`, `src/app/api/auth/**`, `src/app/api/approvals/[token]/route.ts`.

- [ ] Step 1: Password login (bcrypt) + session cookie; role check helper.
- [ ] Step 2: Magic-link issue (signed, single-use, TTL) + validate; tests for expiry/reuse.
- [ ] Step 3: Commit.

### Task 10: Approval + notifications

**Files:** Create `src/app/approve/[token]/page.tsx`, `src/lib/email.ts`.

- [ ] Step 1: On route-to-approval, issue token + email approver a magic link (nodemailer).
- [ ] Step 2: Approve/reject page → transition `APPROVED`/`REJECTED` then `READY_TO_PAY`; AuditLog.
- [ ] Step 3: Integration test approve flow. Commit.

### Task 11: Records list + CSV export

**Files:** Create `src/app/records/page.tsx`, `src/app/api/export/payments/route.ts`, `src/app/api/export/tds/route.ts`.

- [ ] Step 1: List with filters (status/type/date/vendor).
- [ ] Step 2: Payment-list CSV (payee, gross, tds, net) and TDS-report CSV (vendor, PAN, section, rate, deducted).
- [ ] Step 3: Test CSV content for a seeded approved record. Commit.

---

## Self-Review

- **Spec coverage:** intake (T7), extraction (T6), TDS engine (T3), review (T8), auth (T9), approval+magic link (T9/T10), records+export (T11), audit log (T5 + each transition task), money-as-paise (T2, global). Phase 2 WhatsApp intentionally excluded. ✓
- **Placeholders:** none — model id deferral is explicit and points to the claude-api reference. ✓
- **Type consistency:** `suggestTds`/`TdsSuggestion` used consistently; money in paise throughout. ✓
