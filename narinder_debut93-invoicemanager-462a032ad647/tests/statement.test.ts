import { describe, it, expect } from "vitest";
import { parseStatement, parseBankDate, parseAmountPaise, matchTransactions } from "../src/lib/statement";

describe("parsing", () => {
  it("dates in common bank formats", () => {
    expect(parseBankDate("05/10/2026")).toBe("2026-10-05");
    expect(parseBankDate("5-Oct-2026")).toBe("2026-10-05");
    expect(parseBankDate("05/10/26")).toBe("2026-10-05");
    expect(parseBankDate("2026-10-05")).toBe("2026-10-05");
    expect(parseBankDate("nonsense")).toBeNull();
    expect(parseBankDate("31/02/2026")).toBeNull();
  });
  it("amounts with commas, symbols and blanks", () => {
    expect(parseAmountPaise("1,96,610.17")).toBe(196610_17);
    expect(parseAmountPaise("₹ 2,000")).toBe(2000_00);
    expect(parseAmountPaise("")).toBe(0);
    expect(parseAmountPaise("0.10")).toBe(10);
    expect(parseAmountPaise("1,00,000.00 Dr")).toBe(100000_00);
  });
  it("skips the preamble, reads quoted fields, keeps debits and credits", () => {
    const csv = [
      "Account Statement,,,,",
      "Branch: Mohali,,,,",
      "Date,Narration,Chq./Ref.No.,Withdrawal Amt.,Deposit Amt.,Closing Balance",
      '05/10/26,"NEFT-HDFCN2610-ACME CLOUD, PVT",HDFCN26100001,"1,96,610.17",,500000',
      "06/10/26,Client receipt,UTRX1,,50000.00,550000",
      ",,,,,",
    ].join("\n");
    const r = parseStatement(csv);
    expect(r.errors).toEqual([]);
    expect(r.txns).toEqual([
      { date: "2026-10-05", description: "NEFT-HDFCN2610-ACME CLOUD, PVT", reference: "HDFCN26100001", debitPaise: 196610_17, creditPaise: 0 },
      { date: "2026-10-06", description: "Client receipt", reference: "UTRX1", debitPaise: 0, creditPaise: 50000_00 },
    ]);
  });
  it("reads statements with Dr Amount and Cr Amount headers", () => {
    const csv = [
      "Txn No.,Txn Date,Description,Branch Name,Cheque No.,Dr Amount,Cr Amount,Balance,KIMS Remarks",
      "1,24/12/2026,Vendor payment,Mohali,CHQ123,1250.00,,5000,",
      "2,24/12/2026,Refund,Mohali,CHQ456,,250.00,5250,",
    ].join("\n");
    const r = parseStatement(csv);
    expect(r.errors).toEqual([]);
    expect(r.txns).toEqual([
      { date: "2026-12-24", description: "Vendor payment", reference: "CHQ123", debitPaise: 1250_00, creditPaise: 0 },
      { date: "2026-12-24", description: "Refund", reference: "CHQ456", debitPaise: 0, creditPaise: 250_00 },
    ]);
  });
  it("reports a file it cannot read", () => {
    expect(parseStatement("a,b\n1,2").errors.length).toBeGreaterThan(0);
  });
});

describe("matching", () => {
  const pay = (id: string, cash: number, date: string, reference: string | null = null) => ({ id, cashPaise: cash, paidAt: new Date(date + "T10:00:00+05:30"), reference });
  const dbt = (d: string, amt: number, description = "", reference = "") => ({ date: d, description, reference, debitPaise: amt, creditPaise: 0 });

  it("matches by UTR even when amounts repeat", () => {
    const m = matchTransactions([dbt("2026-10-05", 100, "NEFT UTR1234567 ACME")], [pay("a", 100, "2026-10-05", "OTHER999"), pay("b", 100, "2026-10-05", "utr1234567")]);
    expect(m[0]).toEqual({ paymentId: "b", how: "REFERENCE" });
  });
  it("matches a unique amount within a week", () => {
    const m = matchTransactions([dbt("2026-10-08", 250)], [pay("a", 250, "2026-10-05")]);
    expect(m[0]).toEqual({ paymentId: "a", how: "AMOUNT_DATE" });
  });
  it("leaves ambiguous and far-off ones for HR", () => {
    expect(matchTransactions([dbt("2026-10-05", 100)], [pay("a", 100, "2026-10-05"), pay("b", 100, "2026-10-06")])[0]!.paymentId).toBeNull();
    expect(matchTransactions([dbt("2026-12-05", 100)], [pay("a", 100, "2026-10-05")])[0]!.paymentId).toBeNull();
  });
  it("uses each payment once and ignores credits", () => {
    const m = matchTransactions([dbt("2026-10-05", 100), dbt("2026-10-05", 100), { date: "2026-10-05", description: "", reference: "", debitPaise: 0, creditPaise: 100 }], [pay("a", 100, "2026-10-05")]);
    expect(m.map((x) => x.paymentId)).toEqual(["a", null, null]);
  });
});
