import { describe, it, expect } from "vitest";
import {
  invoiceValuePaise,
  balances,
  tdsForPayment,
  paymentSplit,
  validateApprovalAmount,
  validatePaymentAmount,
  statusAfterPayment,
  rejectOutcome,
  summarizeInvoice,
} from "@/lib/payments/rules";
import { toPaise } from "@/lib/money";

describe("invoiceValuePaise", () => {
  it("is taxable + GST, recovered as net payable + TDS", () => {
    // ₹2,50,000 + ₹45,000 GST = ₹2,95,000; TDS ₹25,000; net ₹2,70,000
    expect(invoiceValuePaise({ netPayablePaise: toPaise(270000), tdsAmountPaise: toPaise(25000) })).toBe(toPaise(295000));
  });
});

describe("balances", () => {
  it("splits what is left to approve from what is approved but unpaid", () => {
    const b = balances({ invoiceValuePaise: toPaise(1000000), approvedPaise: toPaise(200000), paidGrossPaise: toPaise(50000) });
    expect(b.toApprovePaise).toBe(toPaise(800000));
    expect(b.approvedUnpaidPaise).toBe(toPaise(150000));
  });
});

describe("tdsForPayment (rule A: proportional)", () => {
  const value = toPaise(295000);
  const total = toPaise(25000);

  it("takes a proportional share of the invoice's TDS", () => {
    // ₹1,00,000 of ₹2,95,000 → 25,000 × 100000/295000 = ₹8,474.58
    const tds = tdsForPayment({ totalTdsPaise: total, invoiceValuePaise: value, paidGrossSoFarPaise: 0, paidTdsSoFarPaise: 0, grossPaise: toPaise(100000) });
    expect(tds).toBe(847458);
  });

  it("the payment that settles the invoice takes exactly the remaining TDS", () => {
    const first = tdsForPayment({ totalTdsPaise: total, invoiceValuePaise: value, paidGrossSoFarPaise: 0, paidTdsSoFarPaise: 0, grossPaise: toPaise(100000) });
    const last = tdsForPayment({ totalTdsPaise: total, invoiceValuePaise: value, paidGrossSoFarPaise: toPaise(100000), paidTdsSoFarPaise: first, grossPaise: toPaise(195000) });
    expect(first + last).toBe(total);
  });

  it("paying in one go deducts all of it", () => {
    expect(tdsForPayment({ totalTdsPaise: total, invoiceValuePaise: value, paidGrossSoFarPaise: 0, paidTdsSoFarPaise: 0, grossPaise: value })).toBe(total);
  });

  it("no TDS means none on any payment", () => {
    expect(tdsForPayment({ totalTdsPaise: 0, invoiceValuePaise: value, paidGrossSoFarPaise: 0, paidTdsSoFarPaise: 0, grossPaise: toPaise(1000) })).toBe(0);
  });

  it("is exact on very large amounts (no floating-point drift)", () => {
    // Independent big-integer reference: round half up of total*gross/value.
    const total = 1_234_567_891, value = 2_000_000_011, gross = 1_999_999_999;
    const expected = Number((BigInt(total) * BigInt(gross) * 2n + BigInt(value)) / (2n * BigInt(value)));
    expect(tdsForPayment({ totalTdsPaise: total, invoiceValuePaise: value, paidGrossSoFarPaise: 0, paidTdsSoFarPaise: 0, grossPaise: gross })).toBe(expected);
  });

  it("whatever the split, per-payment TDS always adds up to the total, to the paisa", () => {
    // deterministic pseudo-random so a failure is reproducible
    let seed = 12345;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;

    for (let run = 0; run < 300; run++) {
      const value = 1 + Math.floor(rnd() * 1_000_000_000);
      const totalTds = Math.floor(rnd() * Math.min(value, 200_000_000));
      const parts = 1 + Math.floor(rnd() * 6);

      // cut the invoice value into `parts` positive pieces
      const cuts = Array.from({ length: parts - 1 }, () => Math.floor(rnd() * value)).sort((a, b) => a - b);
      const edges = [0, ...cuts, value];
      const pieces = edges.slice(1).map((e, i) => e - edges[i]!).filter((p) => p > 0);

      let paidGross = 0, paidTds = 0, sumTds = 0;
      for (const gross of pieces) {
        const tds = tdsForPayment({ totalTdsPaise: totalTds, invoiceValuePaise: value, paidGrossSoFarPaise: paidGross, paidTdsSoFarPaise: paidTds, grossPaise: gross });
        expect(tds).toBeGreaterThanOrEqual(0);
        expect(tds).toBeLessThanOrEqual(gross); // never deduct more than the payment
        paidGross += gross; paidTds += tds; sumTds += tds;
      }
      expect(paidGross).toBe(value);
      expect(sumTds).toBe(totalTds);
    }
  });
});

describe("paymentSplit", () => {
  it("cash sent is the value settled minus the TDS", () => {
    const s = paymentSplit({ totalTdsPaise: toPaise(25000), invoiceValuePaise: toPaise(295000), paidGrossSoFarPaise: 0, paidTdsSoFarPaise: 0, grossPaise: toPaise(100000) });
    expect(s.grossPaise).toBe(toPaise(100000));
    expect(s.tdsPaise).toBe(847458);
    expect(s.cashPaise).toBe(toPaise(100000) - 847458);
  });
});

describe("validateApprovalAmount", () => {
  it("accepts an amount up to the balance still to approve", () => {
    expect(validateApprovalAmount(toPaise(200000), toPaise(1000000))).toBeNull();
    expect(validateApprovalAmount(toPaise(1000000), toPaise(1000000))).toBeNull();
  });
  it("rejects zero, negatives, fractions of a paisa and amounts above the balance", () => {
    expect(validateApprovalAmount(0, 100)).toMatch(/greater than zero/i);
    expect(validateApprovalAmount(-5, 100)).toMatch(/greater than zero/i);
    expect(validateApprovalAmount(10.5, 100)).toMatch(/valid amount/i);
    expect(validateApprovalAmount(101, 100)).toMatch(/still to approve/i);
  });
  it("says so when there is nothing left to approve", () => {
    expect(validateApprovalAmount(1, 0)).toMatch(/nothing left/i);
  });
});

describe("validatePaymentAmount", () => {
  it("accepts up to the approved-but-unpaid amount", () => {
    expect(validatePaymentAmount(toPaise(50000), toPaise(200000))).toBeNull();
    expect(validatePaymentAmount(toPaise(200000), toPaise(200000))).toBeNull();
  });
  it("cannot pay beyond what is approved", () => {
    expect(validatePaymentAmount(toPaise(200001), toPaise(200000))).toMatch(/approved/i);
  });
  it("rejects zero and non-numbers", () => {
    expect(validatePaymentAmount(0, 100)).toMatch(/greater than zero/i);
    expect(validatePaymentAmount(Number.NaN, 100)).toMatch(/valid amount/i);
  });
});

describe("statusAfterPayment", () => {
  const value = toPaise(1000000);
  it("PAID when the whole invoice value is paid", () => {
    expect(statusAfterPayment({ invoiceValuePaise: value, approvedPaise: value, paidGrossPaise: value })).toBe("PAID");
  });
  it("PARTLY_PAID when everything approved is paid but part of the invoice is not approved", () => {
    expect(statusAfterPayment({ invoiceValuePaise: value, approvedPaise: toPaise(200000), paidGrossPaise: toPaise(200000) })).toBe("PARTLY_PAID");
  });
  it("READY_TO_PAY while approved money is still unpaid", () => {
    expect(statusAfterPayment({ invoiceValuePaise: value, approvedPaise: toPaise(500000), paidGrossPaise: toPaise(200000) })).toBe("READY_TO_PAY");
    expect(statusAfterPayment({ invoiceValuePaise: value, approvedPaise: value, paidGrossPaise: toPaise(200000) })).toBe("READY_TO_PAY");
  });
});

describe("rejectOutcome", () => {
  it("rejects outright when nothing was ever approved", () => {
    expect(rejectOutcome(0)).toBe("REJECTED");
  });
  it("closes the invoice when part was already approved", () => {
    expect(rejectOutcome(toPaise(200000))).toBe("CLOSED");
  });
});

describe("summarizeInvoice", () => {
  const tds = { netPayablePaise: toPaise(270000), tdsAmountPaise: toPaise(25000) };

  it("summarises an invoice that has been part approved and part paid", () => {
    const s = summarizeInvoice({
      tds,
      approvals: [{ amountPaise: toPaise(100000) }, { amountPaise: toPaise(50000) }],
      payments: [{ grossPaise: toPaise(100000), tdsPaise: 847458, cashPaise: toPaise(100000) - 847458 }],
    });
    expect(s.valuePaise).toBe(toPaise(295000));
    expect(s.approvedPaise).toBe(toPaise(150000));
    expect(s.paidGrossPaise).toBe(toPaise(100000));
    expect(s.paidTdsPaise).toBe(847458);
    expect(s.paidCashPaise).toBe(toPaise(100000) - 847458);
    expect(s.toApprovePaise).toBe(toPaise(145000));
    expect(s.approvedUnpaidPaise).toBe(toPaise(50000));
  });

  it("an invoice with no approvals or payments is all still to approve", () => {
    const s = summarizeInvoice({ tds, approvals: [], payments: [] });
    expect(s.toApprovePaise).toBe(toPaise(295000));
    expect(s.approvedUnpaidPaise).toBe(0);
  });

  it("copes with an invoice that has no TDS assessment yet", () => {
    const s = summarizeInvoice({ tds: null, approvals: [], payments: [] });
    expect(s.valuePaise).toBe(0);
    expect(s.totalTdsPaise).toBe(0);
  });
});
