"use server";

import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { saveUpload } from "@/lib/storage";
import { processSubmission, runExtractionAndSuggest, isValidPan } from "@/lib/processing";
import { revalidatePath } from "next/cache";
import { suggestTds } from "@/lib/tds/engine";
import { transition } from "@/lib/audit";
import { toPaise, formatINR } from "@/lib/money";
import {
  issueApprovalToken,
  checkApprovalToken,
  consumeApprovalToken,
  login,
  logout,
  currentUser,
  requireUser,
  homePathForRole,
  changeOwnPassword,
  adminSetPassword,
} from "@/lib/auth";
import { sendMail, approvalEmail } from "@/lib/email";
import { notifyHrNewUpload, notifyUploaderPaid } from "@/lib/notify";
import { findOrCreateVendor } from "@/lib/vendor";
import { loadTdsRules } from "@/lib/tds/load";
import { assignReference } from "@/lib/reference";
import { syncToDrive, renameDriveCopy } from "@/lib/drive-sync";
import { FILE_PATTERN_KEY, DEFAULT_FILE_PATTERN, validateFilePattern } from "@/lib/filename";
import { parseStatement, matchTransactions } from "@/lib/statement";
import { BANK_NAMES } from "@/lib/banks";
import { TXN_CLASSES } from "@/lib/statement-classes";
import {
  recordApproval,
  rejectBalance,
  recordPayment,
  requestBalanceApproval,
  closeShort,
  PaymentError,
} from "@/lib/payments/service";
import { uniqueCategoryCode } from "@/lib/categories";
import { setSetting, NAMING_PATTERN_KEY } from "@/lib/settings";
import { validatePattern } from "@/lib/naming";

// --- Auth actions ---

export async function doLogin(formData: FormData): Promise<void> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const ok = await login(email, password);
  if (!ok) redirect("/login?error=1");
  const user = await currentUser();
  redirect(homePathForRole(user!.role));
}

export async function doLogout(): Promise<void> {
  await logout();
  redirect("/login");
}

/** Upload form -> create submission, store file, run extraction. */
export async function createSubmission(formData: FormData): Promise<void> {
  const user = await requireUser(["SUBMITTER", "HR", "ADMIN", "APPROVER"]);
  const file = formData.get("file") as File | null;
  const type = String(formData.get("type") ?? "VENDOR_INVOICE");
  if (!file || file.size === 0) throw new Error("No file uploaded");
  if (file.size > 10 * 1024 * 1024) {
    redirect("/upload?error=" + encodeURIComponent("Invoice file is too large (max 10 MB)."));
  }

  // Category is required — check before storing anything.
  const categoryId = String(formData.get("categoryId") ?? "");
  const category = categoryId ? await prisma.category.findFirst({ where: { id: categoryId, active: true } }) : null;
  if (!category) redirect("/upload?error=" + encodeURIComponent("Please choose a category."));

  const requestedVendorId = type === "VENDOR_INVOICE" ? String(formData.get("vendorId") ?? "").trim() : "";
  const selectedVendor = requestedVendorId
    ? await prisma.vendor.findUnique({ where: { id: requestedVendorId }, select: { id: true } })
    : null;
  if (requestedVendorId && !selectedVendor) {
    redirect("/upload?error=" + encodeURIComponent("Please choose a valid vendor."));
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const mime = file.type || "application/octet-stream";
  const filePath = await saveUpload(buffer, mime);

  const submission = await prisma.submission.create({
    data: {
      type,
      status: "DRAFT",
      submitterId: user.id,
      filePath,
      fileMime: mime,
      description: String(formData.get("description") ?? "") || null,
      categoryId: category!.id,
      vendorId: selectedVendor?.id ?? null,
      // An Approver's upload already carries approval authority.
      autoApproved: user.role === "APPROVER",
    },
  });

  if (type === "REIMBURSEMENT") {
    await prisma.reimbursement.create({
      data: {
        submissionId: submission.id,
        payeeName: String(formData.get("payeeName") ?? ""),
        payeeBankHint: String(formData.get("payeeBankHint") ?? ""),
        reason: String(formData.get("reason") ?? ""),
      },
    });
  }

  await transition(submission.id, "EXTRACTING", { note: `Submitted by ${user.name}.` });
  await processSubmission(submission.id);

  const ex = await prisma.extractedData.findUnique({ where: { submissionId: submission.id } });
  await notifyHrNewUpload(submission.id, `${type} — ${ex?.vendorName ?? "vendor TBD"}`);

  // Submitters land on their own list; HR/Admin go straight to review.
  redirect(user.role === "SUBMITTER" || user.role === "APPROVER" ? "/my" : `/review/${submission.id}`);
}

/** HR review -> save corrected fields, recompute TDS, route to approval. */
export async function confirmReview(formData: FormData): Promise<void> {
  await requireUser(["HR", "ADMIN"]);
  const id = String(formData.get("submissionId"));
  const natureOfExpense = String(formData.get("natureOfExpense") ?? "");
  const vendorName = String(formData.get("vendorName") ?? "");
  const vendorPan = String(formData.get("vendorPan") ?? "");
  const vendorGstin = String(formData.get("vendorGstin") ?? "");
  const bankName = String(formData.get("bankName") ?? "").trim() || null;
  const bankAccountName = String(formData.get("bankAccountName") ?? "").trim() || null;
  const bankAccountNumber = String(formData.get("bankAccountNumber") ?? "").trim() || null;
  const bankIfsc = String(formData.get("bankIfsc") ?? "").trim() || null;
  const taxableRupees = Number(formData.get("taxableValueRupees") ?? 0);
  const gstRupees = Number(formData.get("gstAmountRupees") || 0);
  const totalRaw = String(formData.get("totalAmountRupees") ?? "").trim();
  const totalRupees = totalRaw === "" ? null : Number(totalRaw);
  const description = String(formData.get("description") ?? "");
  const reviewCategoryId = String(formData.get("categoryId") ?? "");

  // Upsert, not update: when AI extraction failed there is no row yet, and HR
  // typing the details in by hand must still work.
  const fields = {
    vendorName,
    vendorPan,
    vendorGstin,
    bankName,
    bankAccountName,
    bankAccountNumber,
    bankIfsc,
    natureOfExpense,
    taxableValuePaise: toPaise(taxableRupees),
    gstAmountPaise: toPaise(gstRupees),
    totalAmountPaise: totalRupees == null ? null : toPaise(totalRupees),
  };
  await prisma.extractedData.upsert({
    where: { submissionId: id },
    update: fields,
    create: { submissionId: id, ...fields },
  });

  // Re-link the vendor master record based on HR's corrected fields.
  const vendorId = await findOrCreateVendor({ name: vendorName, pan: vendorPan, gstin: vendorGstin });
  await prisma.submission.update({
    where: { id },
    data: {
      vendorId: vendorId ?? undefined,
      description: description || null,
      // HR may correct the category the uploader picked (only to a real, active one).
      ...((await prisma.category.findFirst({ where: { id: reviewCategoryId, active: true } }))
        ? { categoryId: reviewCategoryId }
        : {}),
    },
  });

  const rules = await loadTdsRules();
  const panPresent = isValidPan(vendorPan);
  const suggestion = suggestTds({
    natureOfExpense,
    amountPaise: toPaise(taxableRupees),
    gstPaise: toPaise(gstRupees),
    totalPaise: totalRupees == null ? null : toPaise(totalRupees),
    panPresent,
    pan: vendorPan,
    rules,
  });

  // HR-only manual control: a blank rate means "use the automatic rules".
  // Only HR/Admin reach this action, so nobody else can override TDS.
  const rateRaw = String(formData.get("tdsRateOverride") ?? "").trim();
  const sectionOverride = String(formData.get("tdsSectionOverride") ?? "").trim();
  if (rateRaw !== "") {
    const rate = Number(rateRaw);
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
      redirect(`/review/${id}?error=` + encodeURIComponent("TDS rate must be between 0 and 100."));
    }
    const base = toPaise(taxableRupees);
    const tds = Math.round((base * rate) / 100);
    const gst = toPaise(gstRupees);
    suggestion.section = sectionOverride || suggestion.section;
    suggestion.ratePercent = rate;
    suggestion.deductibleBasePaise = base;
    suggestion.tdsAmountPaise = tds;
    suggestion.netPayablePaise = base + gst - tds;
    suggestion.flags = [...suggestion.flags, "HR_OVERRIDE" as never];
  }

  await prisma.tdsAssessment.upsert({
    where: { submissionId: id },
    update: {
      section: suggestion.section,
      ratePercent: suggestion.ratePercent,
      deductibleBasePaise: suggestion.deductibleBasePaise,
      tdsAmountPaise: suggestion.tdsAmountPaise,
      netPayablePaise: suggestion.netPayablePaise,
      panPresent,
      flags: JSON.stringify(suggestion.flags),
      isSuggestionOnly: false,
    },
    create: {
      submissionId: id,
      section: suggestion.section,
      ratePercent: suggestion.ratePercent,
      deductibleBasePaise: suggestion.deductibleBasePaise,
      tdsAmountPaise: suggestion.tdsAmountPaise,
      netPayablePaise: suggestion.netPayablePaise,
      panPresent,
      flags: JSON.stringify(suggestion.flags),
      isSuggestionOnly: false,
    },
  });

  // Name the invoice (once) now that the vendor and category are confirmed.
  await assignReference(id);
  await syncToDrive(id); // copy for the CA; never blocks the workflow

  const sub = await prisma.submission.findUniqueOrThrow({
    where: { id },
    select: { autoApproved: true, submitterId: true, submitter: { select: { name: true } } },
  });
  await transition(id, "PENDING_APPROVAL", { note: "HR confirmed fields and TDS." });

  // An approver's own upload carries their approval for the full invoice value:
  // record it as a real approval, no approval request needed.
  if (sub.autoApproved) {
    await recordApproval({
      submissionId: id,
      amountPaise: suggestion.grossPayablePaise,
      approverId: sub.submitterId,
      via: "AUTO",
      note: `Auto-approved: uploaded by ${sub.submitter.name} (Approver).`,
    });
    redirect(`/records`);
  }

  // Issue magic link and email the approver.
  const raw = await issueApprovalToken(id);
  const approver = await prisma.user.findFirst({ where: { role: "APPROVER" } });
  const baseUrl = process.env.APP_BASE_URL ?? "http://localhost:3000";
  if (approver) {
    await sendMail(
      approver.email,
      "Invoice pending your approval",
      approvalEmail(baseUrl, raw, `${vendorName} — ₹${taxableRupees} (TDS ${suggestion.ratePercent}%)`),
    );
  }

  redirect(`/records`);
}

/** Approver decision via the emailed link: approve an amount, or reject the balance. */
export async function decideApproval(formData: FormData): Promise<void> {
  const token = String(formData.get("token"));
  const decision = String(formData.get("decision")); // approve | reject
  const check = await checkApprovalToken(token);
  if (!check.ok) throw new Error(`Approval link ${check.reason}`);

  try {
    if (decision === "approve") {
      await recordApproval({
        submissionId: check.submissionId,
        amountPaise: toPaise(Number(formData.get("amountRupees"))),
        approverId: null,
        via: "LINK",
      });
    } else {
      await rejectBalance({ submissionId: check.submissionId, approverId: null, note: "Declined via approval link." });
    }
  } catch (e) {
    if (e instanceof PaymentError) redirect(`/approve/${token}?error=${encodeURIComponent(e.message)}`);
    throw e;
  }
  await consumeApprovalToken(check.tokenId);
  redirect(`/approve/${token}?done=${decision}`);
}

/** Re-run AI extraction on a submission that's in review (e.g. after a
 * transient failure). Refreshes fields in place; no status change. */
export async function reprocess(formData: FormData): Promise<void> {
  await requireUser(["HR", "ADMIN"]);
  const id = String(formData.get("submissionId"));
  try {
    await runExtractionAndSuggest(id);
    await prisma.auditLog.create({
      data: { submissionId: id, note: "Re-ran AI extraction." },
    });
  } catch (err) {
    await prisma.auditLog.create({
      data: { submissionId: id, note: `Re-extraction failed: ${(err as Error).message}` },
    });
  }
  revalidatePath(`/review/${id}`);
}

/** Logged-in approver decision from the portal queue. */
export async function approveInApp(formData: FormData): Promise<void> {
  const user = await requireUser(["APPROVER", "ADMIN"]);
  const id = String(formData.get("submissionId"));
  const decision = String(formData.get("decision"));
  try {
    if (decision === "approve") {
      await recordApproval({
        submissionId: id,
        amountPaise: toPaise(Number(formData.get("amountRupees"))),
        approverId: user.id,
        via: "PORTAL",
      });
    } else {
      await rejectBalance({ submissionId: id, approverId: user.id, note: `Declined in portal by ${user.name}.` });
    }
  } catch (e) {
    if (e instanceof PaymentError) redirect(`/approvals?error=${encodeURIComponent(e.message)}`);
    throw e;
  }
  revalidatePath("/approvals");
  redirect("/approvals");
}

/** HR records a payment against an approved invoice (whole or part). */
export async function recordPaymentAction(formData: FormData): Promise<void> {
  const user = await requireUser(["HR", "ADMIN"]);
  const id = String(formData.get("submissionId"));
  let result;
  try {
    result = await recordPayment({
      submissionId: id,
      grossPaise: toPaise(Number(formData.get("amountRupees"))),
      method: String(formData.get("paymentMethod") ?? "") || null,
      reference: String(formData.get("paymentRef") ?? "") || null,
      recordedById: user.id,
    });
  } catch (e) {
    if (e instanceof PaymentError) redirect(`/payments?error=${encodeURIComponent(e.message)}`);
    throw e;
  }
  await renameDriveCopy(id);
  await notifyUploaderPaid(id, user.id, result.payment.id); // never throws — a mail problem must not undo a payment
  revalidatePath("/payments");
  redirect("/payments?paid=1");
}

/** HR asks the approver to approve (more of) the balance of a partly paid invoice. */
export async function requestBalanceApprovalAction(formData: FormData): Promise<void> {
  const user = await requireUser(["HR", "ADMIN"]);
  const id = String(formData.get("submissionId"));
  let r;
  try {
    r = await requestBalanceApproval({ submissionId: id, actorId: user.id });
  } catch (e) {
    if (e instanceof PaymentError) redirect(`/invoices/${id}?error=${encodeURIComponent(e.message)}`);
    throw e;
  }

  const sub = await prisma.submission.findUniqueOrThrow({
    where: { id },
    include: { vendor: true, extracted: true },
  });
  const raw = await issueApprovalToken(id);
  const approver = await prisma.user.findFirst({ where: { role: "APPROVER" } });
  const baseUrl = process.env.APP_BASE_URL ?? "http://localhost:3000";
  if (approver) {
    await sendMail(
      approver.email,
      "Invoice balance awaiting your approval",
      approvalEmail(
        baseUrl,
        raw,
        `${sub.reference ?? ""} ${sub.vendor?.name ?? sub.extracted?.vendorName ?? ""} — ` +
          `${formatINR(r.toApprovePaise)} of ${formatINR(r.valuePaise)} still to approve ` +
          `(${formatINR(r.paidGrossPaise)} already paid).`,
      ),
    );
  }
  revalidatePath(`/invoices/${id}`);
  redirect(`/invoices/${id}?ok=requested`);
}

/** Approver/Admin: stop a partly paid invoice short, with a written reason. */
export async function closeInvoiceShortAction(formData: FormData): Promise<void> {
  const user = await requireUser(["APPROVER", "ADMIN"]);
  const id = String(formData.get("submissionId"));
  try {
    await closeShort({ submissionId: id, actorId: user.id, reason: String(formData.get("reason") ?? "") });
  } catch (e) {
    if (e instanceof PaymentError) redirect(`/invoices/${id}?error=${encodeURIComponent(e.message)}`);
    throw e;
  }
  revalidatePath(`/invoices/${id}`);
  redirect(`/invoices/${id}?ok=closed`);
}

/** Create or update a vendor master record. */
export async function saveVendor(formData: FormData): Promise<void> {
  const user = await requireUser(["SUBMITTER", "HR", "ADMIN", "APPROVER"]);
  const id = String(formData.get("id") ?? "");
  if (id && !["HR", "ADMIN"].includes(user.role)) {
    throw new Error("Only HR or Admin can update a vendor.");
  }
  const data = {
    name: String(formData.get("name") ?? "").trim(),
    legalName: String(formData.get("legalName") ?? "") || null,
    contactPerson: String(formData.get("contactPerson") ?? "") || null,
    email: String(formData.get("email") ?? "") || null,
    phone: String(formData.get("phone") ?? "") || null,
    address: String(formData.get("address") ?? "") || null,
    gstin: String(formData.get("gstin") ?? "") || null,
    pan: String(formData.get("pan") ?? "") || null,
    bankAccountName: String(formData.get("bankAccountName") ?? "") || null,
    bankAccountNumber: String(formData.get("bankAccountNumber") ?? "") || null,
    bankIfsc: String(formData.get("bankIfsc") ?? "") || null,
    bankName: String(formData.get("bankName") ?? "") || null,
    notes: String(formData.get("notes") ?? "") || null,
  };
  if (!data.name) throw new Error("Vendor name is required");

  const vendor = id
    ? await prisma.vendor.update({ where: { id }, data })
    : await prisma.vendor.create({ data });
  redirect(`/vendors/${vendor.id}`);
}

/** Upload an agreement/contract document to a vendor. */
export async function uploadVendorDocument(formData: FormData): Promise<void> {
  await requireUser(["HR", "ADMIN"]);
  const vendorId = String(formData.get("vendorId"));
  const title = String(formData.get("title") ?? "Document");
  const file = formData.get("file") as File | null;
  if (!file || file.size === 0) throw new Error("No file uploaded");
  const buffer = Buffer.from(await file.arrayBuffer());
  const mime = file.type || "application/octet-stream";
  const filePath = await saveUpload(buffer, mime);
  await prisma.vendorDocument.create({ data: { vendorId, title, filePath, fileMime: mime } });
  revalidatePath(`/vendors/${vendorId}`);
  redirect(`/vendors/${vendorId}`);
}

/** Admin/HR: send a test email to yourself to verify SMTP. */
export async function sendTestEmail(): Promise<void> {
  const user = await requireUser(["HR", "ADMIN"]);
  let error = "";
  if (!process.env.SMTP_HOST?.trim()) {
    error = "SMTP is not configured; this test email was logged locally and not sent.";
  } else {
    try {
      await sendMail(user.email, "Debut Accounts — test email ✅",
        "<p>Your SMTP settings work. Approval links and notifications will send from here.</p>");
    } catch (e) {
      error = (e as Error).message.slice(0, 200);
    }
  }
  redirect(error ? `/settings?error=${encodeURIComponent(error)}` : "/settings?sent=1");
}

/** Any logged-in user changes their own password (requires the current one). */
export async function changePassword(formData: FormData): Promise<void> {
  const user = await requireUser();
  const current = String(formData.get("currentPassword") ?? "");
  const next = String(formData.get("newPassword") ?? "");
  const confirm = String(formData.get("confirmPassword") ?? "");

  if (next !== confirm) {
    redirect("/account?error=" + encodeURIComponent("New passwords don't match."));
  }
  const result = await changeOwnPassword(user.id, current, next);
  const messages: Record<string, string> = {
    wrong_current: "Current password is incorrect.",
    too_short: "New password must be at least 8 characters.",
    no_password_set: "This account has no password set — ask an admin to set one.",
  };
  if (result !== "ok") {
    redirect("/account?error=" + encodeURIComponent(messages[result] ?? "Could not change password."));
  }
  redirect("/account?changed=1");
}

/** Admin-only: reset any user's password (e.g. rotating seeded demo passwords). */
export async function adminResetPassword(formData: FormData): Promise<void> {
  await requireUser(["ADMIN"]);
  const userId = String(formData.get("userId"));
  const next = String(formData.get("newPassword") ?? "");
  const result = await adminSetPassword(userId, next);
  if (result !== "ok") {
    redirect("/settings?pwerror=" + encodeURIComponent("Password must be at least 8 characters."));
  }
  revalidatePath("/settings");
  redirect("/settings?pwreset=1");
}

/** Admin-only: update a TDS rule's rate(s) and threshold (when the law changes). */
export async function updateTdsRule(formData: FormData): Promise<void> {
  await requireUser(["ADMIN"]);
  const id = String(formData.get("id"));
  const rate = Number(formData.get("ratePercent"));
  const indRaw = String(formData.get("ratePercentIndividual") ?? "").trim();
  const individual = indRaw === "" ? null : Number(indRaw);
  const thresholdRupees = Number(formData.get("thresholdRupees"));

  const valid = (n: number | null) => n === null || (Number.isFinite(n) && n >= 0 && n <= 100);
  if (!valid(rate) || rate === null || !valid(individual) || !Number.isFinite(thresholdRupees) || thresholdRupees < 0) {
    redirect("/settings?ruleerror=" + encodeURIComponent("Rates must be between 0 and 100, threshold must be 0 or more."));
  }

  await prisma.tdsRule.update({
    where: { id },
    data: { ratePercent: rate, ratePercentIndividual: individual, thresholdAnnualPaise: toPaise(thresholdRupees) },
  });
  revalidatePath("/settings");
  redirect("/settings?ruleupdated=1");
}


// --- Admin: categories and the invoice naming pattern ---

export async function addCategory(formData: FormData): Promise<void> {
  await requireUser(["ADMIN"]);
  const name = String(formData.get("name") ?? "").trim();
  if (name.length < 1 || name.length > 40) {
    redirect("/settings?caterror=" + encodeURIComponent("Enter a category name (up to 40 characters)."));
  }
  if (await prisma.category.findUnique({ where: { name } })) {
    redirect("/settings?caterror=" + encodeURIComponent(`"${name}" already exists.`));
  }
  const sortOrder = await prisma.category.count();
  await prisma.category.create({ data: { name, code: await uniqueCategoryCode(name), sortOrder } });
  revalidatePath("/settings");
  redirect("/settings?catok=1");
}

/** Rename a category, or switch it on/off. Its code is fixed once created, so
 * references already issued never change. */
export async function updateCategory(formData: FormData): Promise<void> {
  await requireUser(["ADMIN"]);
  const id = String(formData.get("id"));
  const op = String(formData.get("op"));
  const cat = await prisma.category.findUniqueOrThrow({ where: { id } });

  if (op === "toggle") {
    await prisma.category.update({ where: { id }, data: { active: !cat.active } });
  } else {
    const name = String(formData.get("name") ?? "").trim();
    if (name.length < 1 || name.length > 40) {
      redirect("/settings?caterror=" + encodeURIComponent("Enter a category name (up to 40 characters)."));
    }
    const clash = await prisma.category.findUnique({ where: { name } });
    if (clash && clash.id !== id) {
      redirect("/settings?caterror=" + encodeURIComponent(`"${name}" already exists.`));
    }
    await prisma.category.update({ where: { id }, data: { name } });
  }
  revalidatePath("/settings");
  redirect("/settings?catok=1");
}

export async function saveNamingPattern(formData: FormData): Promise<void> {
  await requireUser(["ADMIN"]);
  const pattern = String(formData.get("pattern") ?? "").trim();
  const problem = validatePattern(pattern);
  if (problem) redirect("/settings?paterror=" + encodeURIComponent(problem));
  await setSetting(NAMING_PATTERN_KEY, pattern);
  revalidatePath("/settings");
  redirect("/settings?patok=1");
}


// --- Google Drive ---

/** HR: retry copying an invoice to Drive after a failure. */
export async function retryDriveUpload(formData: FormData): Promise<void> {
  await requireUser(["HR", "ADMIN"]);
  const id = String(formData.get("submissionId"));
  await syncToDrive(id);
  revalidatePath(`/invoices/${id}`);
  redirect(`/invoices/${id}`);
}

// --- Bank statements ---

/** HR: upload a CSV statement; debits are matched to recorded payments automatically. */
export async function uploadStatement(formData: FormData): Promise<void> {
  const user = await requireUser(["HR", "ADMIN"]);
  const file = formData.get("file");
  const bankName = String(formData.get("bankName") ?? "");
  const fail = (m: string) => redirect("/statements?error=" + encodeURIComponent(m));
  if (!BANK_NAMES.some((bank) => bank === bankName)) return fail("Select a valid bank.");
  if (!(file instanceof File) || file.size === 0) return fail("Choose a CSV file.");
  if (file.size > 5 * 1024 * 1024) return fail("File is too large (max 5 MB).");

  const { txns, errors } = parseStatement(await file.text());
  if (txns.length === 0) return fail(errors[0] ?? "No transactions found in that file.");

  // Re-uploading an overlapping statement must not double-count: skip rows already stored.
  const existing = await prisma.bankTxn.findMany({
    where: { date: { in: [...new Set(txns.map((t) => t.date))] } },
    select: { date: true, description: true, reference: true, debitPaise: true, creditPaise: true, statement: { select: { bankName: true } } },
  });
  const key = (t: { date: string; description: string; reference: string; debitPaise: number; creditPaise: number }) =>
    [t.date, t.description, t.reference, t.debitPaise, t.creditPaise].join("|");
  const seen = new Set(existing.filter((t) => t.statement.bankName === bankName).map(key));
  const fresh = txns.filter((t) => !seen.has(key(t)));
  if (fresh.length === 0) return fail("Every transaction in that file was already uploaded.");

  const taken = new Set((await prisma.bankTxn.findMany({ where: { paymentId: { not: null } }, select: { paymentId: true } })).map((x) => x.paymentId!));
  const payments = (await prisma.payment.findMany({ select: { id: true, cashPaise: true, paidAt: true, reference: true } })).filter((p) => !taken.has(p.id));
  const matches = matchTransactions(fresh, payments);

  const statement = await prisma.bankStatement.create({ data: { filename: file.name.slice(0, 120), bankName, uploadedById: user.id } });
  await prisma.bankTxn.createMany({
    data: fresh.map((t, i) => {
      const m = matches[i]!;
      return {
        statementId: statement.id,
        ...t,
        status: t.debitPaise <= 0 ? "CREDIT" : m.paymentId ? "MATCHED" : "UNMATCHED",
        paymentId: m.paymentId,
        matchedBy: m.how,
      };
    }),
  });
  redirect(`/statements/${statement.id}`);
}

/** HR: link an unmatched debit to a payment by hand. */
export async function linkTxn(formData: FormData): Promise<void> {
  await requireUser(["HR", "ADMIN"]);
  const txnId = String(formData.get("txnId"));
  const paymentId = String(formData.get("paymentId") ?? "");
  const txn = await prisma.bankTxn.findUniqueOrThrow({ where: { id: txnId } });
  const back = `/statements/${txn.statementId}`;
  if (!paymentId) redirect(back + "?error=" + encodeURIComponent("Pick a payment to link."));
  if (await prisma.bankTxn.findFirst({ where: { paymentId } })) redirect(back + "?error=" + encodeURIComponent("That payment is already linked to another transaction."));
  await prisma.bankTxn.update({ where: { id: txnId }, data: { status: "MATCHED", paymentId, matchedBy: "MANUAL", classification: null, note: null } });
  redirect(back);
}

/** HR: say what an unmatched debit was for. */
export async function classifyTxn(formData: FormData): Promise<void> {
  await requireUser(["HR", "ADMIN"]);
  const txnId = String(formData.get("txnId"));
  const classification = String(formData.get("classification") ?? "");
  const txn = await prisma.bankTxn.findUniqueOrThrow({ where: { id: txnId } });
  const back = `/statements/${txn.statementId}`;
  if (!(TXN_CLASSES as readonly string[]).includes(classification)) redirect(back + "?error=" + encodeURIComponent("Choose what this transaction was for."));
  await prisma.bankTxn.update({ where: { id: txnId }, data: { status: "CLASSIFIED", classification, note: String(formData.get("note") ?? "").slice(0, 200) || null, paymentId: null, matchedBy: null } });
  redirect(back);
}

/** HR: undo a link or classification. */
export async function resetTxn(formData: FormData): Promise<void> {
  await requireUser(["HR", "ADMIN"]);
  const txn = await prisma.bankTxn.findUniqueOrThrow({ where: { id: String(formData.get("txnId")) } });
  await prisma.bankTxn.update({ where: { id: txn.id }, data: { status: "UNMATCHED", paymentId: null, matchedBy: null, classification: null, note: null } });
  redirect(`/statements/${txn.statementId}`);
}


/** Admin: the file-name pattern HR uses for invoices (Drive copies, downloads, exports). */
export async function saveFileNamePattern(formData: FormData): Promise<void> {
  await requireUser(["ADMIN"]);
  const pattern = String(formData.get("pattern") ?? "").trim() || DEFAULT_FILE_PATTERN;
  const problem = validateFilePattern(pattern);
  if (problem) redirect("/settings?fnerror=" + encodeURIComponent(problem));
  await setSetting(FILE_PATTERN_KEY, pattern);
  revalidatePath("/settings");
  redirect("/settings?fnok=1");
}
