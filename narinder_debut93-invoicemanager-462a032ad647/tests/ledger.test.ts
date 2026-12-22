import { describe, it, expect } from "vitest";
import { buildLedger, summarize, presetRange, invoiceDateOf, parseDay, type LedgerInvoice } from "../src/lib/ledger";

const d = (s: string) => parseDay(s)!;
const inv = (o: Partial<LedgerInvoice>): LedgerInvoice => ({
  id: "i", reference: null, invoiceNumber: null, vendorKey: "v1", vendorName: "Acme", categoryName: "IT",
  invoiceDate: d("2026-04-10"), valuePaise: 1000_00, approvedPaise: 1000_00, status: "PAID", closedAt: null, payments: [], ...o,
});
const pay = (date: string, gross: number, tds = 0) => ({ id: "p" + date, paidAt: d(date), grossPaise: gross, tdsPaise: tds, cashPaise: gross - tds, method: "NEFT", reference: "U" });

describe("ledger", () => {
  it("running balance: invoice then two payments", () => {
    const { entries } = buildLedger([inv({ payments: [pay("2026-04-20", 300_00, 30_00), pay("2026-05-01", 700_00, 70_00)] })]);
    expect(entries.map((e) => e.balancePaise)).toEqual([1000_00, 700_00, 0]);
  });
  it("closed short writes off the unpaid remainder", () => {
    const { entries } = buildLedger([inv({ status: "CLOSED", closedAt: d("2026-06-01"), payments: [pay("2026-04-20", 400_00)] })]);
    expect(entries.at(-1)).toMatchObject({ kind: "CLOSED", settledPaise: 600_00, balancePaise: 0 });
  });
  it("opening balance carries movements before the range", () => {
    const r = buildLedger([inv({ payments: [pay("2026-04-20", 300_00)] })], { from: d("2026-04-15"), to: null });
    expect(r.opening.get("v1")).toBe(1000_00);
    expect(r.entries).toHaveLength(1);
    expect(r.entries[0]!.balancePaise).toBe(700_00);
  });
  it("keeps vendors' balances separate", () => {
    const { entries } = buildLedger([inv({ id: "a" }), inv({ id: "b", vendorKey: "v2", vendorName: "Beta", valuePaise: 50_00 })]);
    expect(entries.map((e) => e.balancePaise)).toEqual([1000_00, 50_00]);
  });
});

describe("summaries", () => {
  const list = [
    inv({ id: "a", invoiceDate: d("2026-03-31"), payments: [pay("2026-04-02", 1000_00, 100_00)] }),
    inv({ id: "b", invoiceDate: d("2026-04-01"), valuePaise: 200_00, approvedPaise: 100_00, payments: [pay("2026-04-05", 100_00)], status: "PARTLY_PAID" }),
    inv({ id: "c", invoiceDate: d("2026-04-20"), vendorKey: "v2", vendorName: "Beta", categoryName: "Infra", valuePaise: 50_00, status: "CLOSED", closedAt: d("2026-05-01") }),
  ];
  it("groups by month and by financial year (IST boundary 1 April)", () => {
    expect(summarize(list, "month").map((r) => r.key)).toEqual(["2026-03", "2026-04"]);
    expect(summarize(list, "fy").map((r) => r.key)).toEqual(["2025-26", "2026-27"]);
  });
  it("balance excludes closed-short invoices", () => {
    const v = summarize(list, "vendor");
    expect(v.find((r) => r.label === "Beta")!.balancePaise).toBe(0);
    expect(v.find((r) => r.label === "Acme")!.balancePaise).toBe(100_00);
  });
  it("filters by invoice date", () => {
    expect(summarize(list, "vendor", { from: d("2026-04-01"), to: null }).reduce((a, r) => a + r.count, 0)).toBe(2);
  });
});

describe("dates", () => {
  it("presets and invoice date parsing", () => {
    expect(presetRange("fy", new Date("2026-10-13T06:00:00Z"))).toEqual({ from: "2026-04-01", to: "2027-03-31" });
    expect(presetRange("lastmonth", new Date("2026-01-05T06:00:00Z"))).toEqual({ from: "2025-12-01", to: "2025-12-31" });
    expect(invoiceDateOf("garbage", new Date("2026-02-02"))).toEqual(new Date("2026-02-02"));
    expect(invoiceDateOf("2026-10-05", new Date())).toEqual(d("2026-10-05"));
  });
});
