import { describe, it, expect } from "vitest";
import { invoiceFileName, invoiceFileBase, validateFilePattern, DEFAULT_FILE_PATTERN, ddmmyyyy } from "../src/lib/filename";

const d = (s: string) => new Date(`${s}T10:00:00+05:30`);

describe("HR file name", () => {
  it("matches HR's example exactly", () => {
    expect(invoiceFileBase(DEFAULT_FILE_PATTERN, { vendor: "Genius Computer Systems", invoiceNumber: "200", billDate: d("2026-10-01"), payDate: d("2026-10-07") }))
      .toBe("geniuscomputersystems_Invoice No._200_BillDt_01102026_PaymentDt_07102026");
  });
  it("adds the file extension", () => {
    expect(invoiceFileName(DEFAULT_FILE_PATTERN, { vendor: "A", invoiceNumber: "1", billDate: d("2026-10-01"), payDate: null }, "uploads/x.pdf")).toBe("a_Invoice No._1_BillDt_01102026_PaymentDt_Pending.pdf");
  });
  it("cleans vendor and invoice number; fills gaps", () => {
    expect(invoiceFileBase(DEFAULT_FILE_PATTERN, { vendor: "M/s Ltd. & Co", invoiceNumber: "ACS/2026/118", billDate: null, payDate: null }))
      .toBe("msltdco_Invoice No._ACS-2026-118_BillDt_NA_PaymentDt_Pending");
    expect(invoiceFileBase(DEFAULT_FILE_PATTERN, { vendor: null, invoiceNumber: null, billDate: null, payDate: null })).toContain("vendor_Invoice No._NA");
  });
  it("uses IST for dates near midnight", () => {
    expect(ddmmyyyy(new Date("2026-09-30T20:00:00Z"))).toBe("01102026");
  });
  it("validates patterns", () => {
    expect(validateFilePattern(DEFAULT_FILE_PATTERN)).toBeNull();
    expect(validateFilePattern("{VENDOR}_{NOPE}")).toMatch(/Unknown placeholder/);
    expect(validateFilePattern("a/b")).toMatch(/cannot contain/);
    expect(validateFilePattern("")).toBeTruthy();
  });
});
