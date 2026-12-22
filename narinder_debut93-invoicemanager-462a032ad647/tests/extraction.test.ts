import { describe, it, expect, vi } from "vitest";
import { ExtractedInvoiceSchema } from "@/lib/extraction/schema";
import { extractInvoice } from "@/lib/extraction/vision";

describe("ExtractedInvoiceSchema", () => {
  it("accepts a valid extracted object", () => {
    const parsed = ExtractedInvoiceSchema.parse({
      vendorName: "Acme Consulting",
      vendorPan: "ABCDE1234F",
      vendorGstin: null,
      bankName: "Example Bank",
      bankAccountName: "Acme Consulting",
      bankAccountNumber: "001234567890",
      bankIfsc: "EXAM0001234",
      invoiceNumber: "INV-1",
      invoiceDate: "2026-09-01",
      taxableValueRupees: 100000,
      gstAmountRupees: 18000,
      totalAmountRupees: 118000,
      currency: "INR",
      natureOfExpense: "professional_fees",
      perFieldConfidence: { vendorName: "high" },
    });
    expect(parsed.vendorName).toBe("Acme Consulting");
  });

  it("rejects a malformed object (wrong types)", () => {
    expect(() =>
      ExtractedInvoiceSchema.parse({ taxableValueRupees: "lots" }),
    ).toThrow();
  });
});

describe("extractInvoice", () => {
  it("parses JSON returned by the model (fenced) via injected completer", async () => {
    const complete = vi.fn().mockResolvedValue(
      '```json\n{"vendorName":"Acme","vendorPan":"ABCDE1234F","vendorGstin":null,' +
        '"bankName":"Example Bank","bankAccountName":"Acme","bankAccountNumber":"001234567890",' +
        '"bankIfsc":"EXAM0001234",' +
        '"invoiceNumber":"INV-9","invoiceDate":"2026-09-10","taxableValueRupees":50000,' +
        '"gstAmountRupees":9000,"totalAmountRupees":59000,"currency":"INR",' +
        '"natureOfExpense":"contractor","perFieldConfidence":{"vendorName":"high"}}\n```',
    );

    const result = await extractInvoice(Buffer.from("fake"), "image/png", complete);
    expect(result.vendorName).toBe("Acme");
    expect(result.natureOfExpense).toBe("contractor");
    expect(result.totalAmountRupees).toBe(59000);
    expect(result.bankAccountNumber).toBe("001234567890");
    expect(result.bankIfsc).toBe("EXAM0001234");
    expect(complete).toHaveBeenCalledOnce();
  });
});
