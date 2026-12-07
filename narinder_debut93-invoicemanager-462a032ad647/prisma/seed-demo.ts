/**
 * Demo invoices for trying the app out locally — one at each stage, built through
 * the real approval/payment code so the states are genuine. Safe to run twice
 * (it stops if demo data is already there). Never run against production.
 *
 *   docker compose exec app npx tsx prisma/seed-demo.ts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { prisma } from "../src/lib/db";
import { ensureDefaultCategories } from "../src/lib/categories";
import { assignReference } from "../src/lib/reference";
import { recordApproval, recordPayment, closeShort } from "../src/lib/payments/service";

const R = (rupees: number) => Math.round(rupees * 100);

async function main() {
  if ((await prisma.submission.count({ where: { description: { startsWith: "DEMO" } } })) > 0) {
    console.log("Demo data is already there — nothing to do.");
    return;
  }

  await ensureDefaultCategories();
  const cat = Object.fromEntries((await prisma.category.findMany()).map((c) => [c.code, c]));
  const uploader = await prisma.user.findFirstOrThrow({ where: { role: "SUBMITTER" } });
  const hr = await prisma.user.findFirstOrThrow({ where: { role: "HR" } });
  const daljit = await prisma.user.findFirstOrThrow({ where: { role: "APPROVER" } });

  // A visible placeholder so "View invoice" has something to show.
  mkdirSync("uploads", { recursive: true });
  writeFileSync(
    "uploads/demo-invoice.svg",
    `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="#fff" stroke="#cbd5e1"/>` +
      `<text x="300" y="170" font-family="Arial" font-size="26" text-anchor="middle" fill="#0f172a">DEMO INVOICE</text>` +
      `<text x="300" y="210" font-family="Arial" font-size="16" text-anchor="middle" fill="#64748b">Placeholder image for local testing</text></svg>`,
  );

  const vendor = (name: string, pan: string, gstin: string, bank?: { name: string; no: string; ifsc: string }) =>
    prisma.vendor.create({
      data: { name, pan, gstin, ...(bank ? { bankName: bank.name, bankAccountNumber: bank.no, bankIfsc: bank.ifsc, bankAccountName: name } : {}) },
    });
  const acme = await vendor("Acme Cloud Services Pvt Ltd", "AABCA1234C", "27AABCA1234C1Z5", { name: "HDFC Bank", no: "50100234567890", ifsc: "HDFC0001234" });
  const bright = await vendor("BrightBuild Contractors", "AABCB5678D", "29AABCB5678D1Z2", { name: "ICICI Bank", no: "000405012345", ifsc: "ICIC0000004" });
  const nimbus = await vendor("Nimbus Networks LLP", "AAFFN9012E", "06AAFFN9012E1ZP"); // no bank details on purpose

  type V = Awaited<ReturnType<typeof vendor>>;
  async function invoice(o: {
    v: V; category: "IT" | "INFRA"; taxable: number; gst: number; rate: number; section: string; nature: string;
    status: "PENDING_HR_REVIEW" | "PENDING_APPROVAL"; by?: typeof uploader; no: string; note: string; auto?: boolean;
  }) {
    const taxable = R(o.taxable), gst = R(o.gst), tds = Math.round((taxable * o.rate) / 100), value = taxable + gst;
    const s = await prisma.submission.create({
      data: {
        type: "VENDOR_INVOICE", status: o.status, submitterId: (o.by ?? uploader).id,
        filePath: "uploads/demo-invoice.svg", fileMime: "image/svg+xml", description: `DEMO: ${o.note}`,
        categoryId: cat[o.category]!.id, vendorId: o.v.id, autoApproved: !!o.auto,
      },
    });
    await prisma.extractedData.create({
      data: { submissionId: s.id, vendorName: o.v.name, vendorPan: o.v.pan, vendorGstin: o.v.gstin, invoiceNumber: o.no, invoiceDate: "2026-10-05", taxableValuePaise: taxable, gstAmountPaise: gst, totalAmountPaise: value, natureOfExpense: o.nature, currency: "INR" },
    });
    await prisma.tdsAssessment.create({
      data: { submissionId: s.id, section: o.section, ratePercent: o.rate, deductibleBasePaise: taxable, tdsAmountPaise: tds, netPayablePaise: value - tds, panPresent: true, flags: "[]", isSuggestionOnly: o.status === "PENDING_HR_REVIEW" },
    });
    if (o.status !== "PENDING_HR_REVIEW") await assignReference(s.id); // HR gives it a name on confirm
    await prisma.auditLog.create({ data: { submissionId: s.id, toStatus: o.status, note: "Demo data." } });
    return s.id;
  }
  const approve = (id: string, rupees: number) => recordApproval({ submissionId: id, amountPaise: R(rupees), approverId: daljit.id, via: "PORTAL" });
  const pay = (id: string, rupees: number, utr: string) => recordPayment({ submissionId: id, grossPaise: R(rupees), method: "NEFT", reference: utr, recordedById: hr.id });

  // 1. Waiting for HR to review and confirm (the AI-extracted fields are already filled in)
  await invoice({ v: acme, category: "IT", taxable: 150000, gst: 27000, rate: 10, section: "194J", nature: "professional_fees", status: "PENDING_HR_REVIEW", no: "ACS/2026/118", note: "waiting for HR review" });
  // 2. Uploaded by Daljit — pre-approved; confirming it should go straight to payment
  await invoice({ v: nimbus, category: "INFRA", taxable: 80000, gst: 14400, rate: 2, section: "194C", nature: "contractor", status: "PENDING_HR_REVIEW", by: daljit, auto: true, no: "NN-2210", note: "uploaded by the approver (pre-approved)" });
  // 3. HR confirmed it — waiting for Daljit. Try approving only part of it.
  await invoice({ v: bright, category: "INFRA", taxable: 1000000, gst: 180000, rate: 2, section: "194C", nature: "contractor", status: "PENDING_APPROVAL", no: "BB/0420", note: "waiting for Daljit - try approving part of it" });
  // 4. Management's example: 10 lakh invoice, 2 lakh approved, nothing paid yet — pay 2 lakh as HR
  const ex = await invoice({ v: acme, category: "IT", taxable: 1000000, gst: 0, rate: 10, section: "194J", nature: "professional_fees", status: "PENDING_APPROVAL", no: "ACS/2026/121", note: "10 lakh invoice, 2 lakh approved" });
  await approve(ex, 200000);
  // 5. Part paid, balance not yet approved — HR can request approval for the rest; Daljit can close it short
  const part = await invoice({ v: bright, category: "INFRA", taxable: 500000, gst: 90000, rate: 2, section: "194C", nature: "contractor", status: "PENDING_APPROVAL", no: "BB/0419", note: "part paid, balance not approved" });
  await approve(part, 200000); await pay(part, 200000, "DEMO-UTR-1001");
  // 6. Paid in two instalments
  const done = await invoice({ v: nimbus, category: "IT", taxable: 300000, gst: 54000, rate: 2, section: "194J", nature: "technical_fees", status: "PENDING_APPROVAL", no: "NN-2188", note: "paid in two instalments" });
  await approve(done, 354000); await pay(done, 100000, "DEMO-UTR-1002"); await pay(done, 254000, "DEMO-UTR-1003");
  // 7. Closed short (credit note)
  const closed = await invoice({ v: acme, category: "INFRA", taxable: 200000, gst: 0, rate: 10, section: "194J", nature: "professional_fees", status: "PENDING_APPROVAL", no: "ACS/2026/099", note: "closed short after a credit note" });
  await approve(closed, 100000); await pay(closed, 100000, "DEMO-UTR-1004");
  await closeShort({ submissionId: closed, actorId: daljit.id, reason: "Credit note CN-17 issued for the balance" });

  console.log("Demo data created: 7 invoices across all stages, 3 vendors.");
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
