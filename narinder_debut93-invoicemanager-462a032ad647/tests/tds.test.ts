import { describe, it, expect } from "vitest";
import { suggestTds } from "@/lib/tds/engine";
import { DEFAULT_TDS_RULES } from "@/lib/tds/rules";
import { toPaise } from "@/lib/money";

const rules = DEFAULT_TDS_RULES;

describe("suggestTds", () => {
  it("194J professional fees at 10% with PAN", () => {
    const r = suggestTds({
      natureOfExpense: "professional_fees",
      amountPaise: toPaise(100000),
      panPresent: true,
      rules,
    });
    expect(r.section).toBe("194J");
    expect(r.ratePercent).toBe(10);
    expect(r.tdsAmountPaise).toBe(toPaise(10000));
    expect(r.netPayablePaise).toBe(toPaise(90000));
    expect(r.isSuggestionOnly).toBe(true);
  });

  it("194C contractor at 2% with PAN", () => {
    const r = suggestTds({
      natureOfExpense: "contractor",
      amountPaise: toPaise(50000),
      panPresent: true,
      rules,
    });
    expect(r.section).toBe("194C");
    expect(r.ratePercent).toBe(2);
    expect(r.tdsAmountPaise).toBe(toPaise(1000));
  });

  it("194H commission at 2% and 194I rent at 10%", () => {
    expect(
      suggestTds({ natureOfExpense: "commission", amountPaise: toPaise(20000), panPresent: true, rules }).ratePercent,
    ).toBe(2);
    expect(
      suggestTds({ natureOfExpense: "rent", amountPaise: toPaise(20000), panPresent: true, rules }).ratePercent,
    ).toBe(10);
  });

  it("forces 20% and flags when PAN is missing", () => {
    const r = suggestTds({
      natureOfExpense: "professional_fees",
      amountPaise: toPaise(100000),
      panPresent: false,
      rules,
    });
    expect(r.ratePercent).toBe(20);
    expect(r.tdsAmountPaise).toBe(toPaise(20000));
    expect(r.flags).toContain("NO_PAN_20PCT");
  });

  it("unknown nature: no rate, flagged for manual", () => {
    const r = suggestTds({
      natureOfExpense: "mystery",
      amountPaise: toPaise(5000),
      panPresent: true,
      rules,
    });
    expect(r.ratePercent).toBe(0);
    expect(r.tdsAmountPaise).toBe(0);
    expect(r.flags).toContain("UNKNOWN_NATURE");
  });

  it("flags below-threshold but still suggests", () => {
    const r = suggestTds({
      natureOfExpense: "contractor",
      amountPaise: toPaise(1000),
      panPresent: true,
      rules,
    });
    expect(r.flags).toContain("BELOW_THRESHOLD");
    expect(r.section).toBe("194C");
  });
});

describe("GST handling (CBDT Circular 23/2017)", () => {
  const base = { natureOfExpense: "professional_fees", panPresent: true, rules };

  it("deducts TDS on the taxable value only, but payable includes GST", () => {
    // ₹2,50,000 + ₹45,000 GST, 10% TDS => TDS ₹25,000, vendor is paid ₹2,70,000
    const r = suggestTds({ ...base, amountPaise: toPaise(250000), gstPaise: toPaise(45000) });
    expect(r.deductibleBasePaise).toBe(toPaise(250000));
    expect(r.tdsAmountPaise).toBe(toPaise(25000));
    expect(r.grossPayablePaise).toBe(toPaise(295000));
    expect(r.netPayablePaise).toBe(toPaise(270000));
  });

  it("is backward compatible when no GST is supplied", () => {
    const r = suggestTds({ ...base, amountPaise: toPaise(100000) });
    expect(r.grossPayablePaise).toBe(toPaise(100000));
    expect(r.netPayablePaise).toBe(toPaise(90000));
  });
});

describe("194C payee type (1% individual/HUF, 2% others)", () => {
  const base = { natureOfExpense: "contractor", amountPaise: toPaise(100000), panPresent: true, rules };

  it("1% when the PAN's 4th letter is P (individual)", () => {
    const r = suggestTds({ ...base, pan: "ABCPD1234E" });
    expect(r.ratePercent).toBe(1);
    expect(r.tdsAmountPaise).toBe(toPaise(1000));
  });
  it("1% for H (HUF)", () => {
    expect(suggestTds({ ...base, pan: "ABCHD1234E" }).ratePercent).toBe(1);
  });
  it("2% for company (C) and firm (F)", () => {
    expect(suggestTds({ ...base, pan: "ABCCD1234E" }).ratePercent).toBe(2);
    expect(suggestTds({ ...base, pan: "ABCFD1234E" }).ratePercent).toBe(2);
  });
  it("uses the standard 2% when the PAN is not known", () => {
    expect(suggestTds(base).ratePercent).toBe(2);
  });
  it("a missing PAN still forces 20%", () => {
    expect(suggestTds({ ...base, panPresent: false }).ratePercent).toBe(20);
  });
  it("does not lower any other section for individuals", () => {
    const r = suggestTds({ natureOfExpense: "professional_fees", amountPaise: toPaise(100000), panPresent: true, pan: "ABCPD1234E", rules });
    expect(r.ratePercent).toBe(10);
  });
});

describe("amount cross-check", () => {
  const base = { natureOfExpense: "professional_fees", amountPaise: toPaise(250000), gstPaise: toPaise(45000), panPresent: true, rules };

  it("flags AMOUNT_MISMATCH when taxable + GST differs from the invoice total", () => {
    expect(suggestTds({ ...base, totalPaise: toPaise(300000) }).flags).toContain("AMOUNT_MISMATCH");
  });
  it("accepts a ₹1 rounding difference", () => {
    expect(suggestTds({ ...base, totalPaise: toPaise(295000.5) }).flags).not.toContain("AMOUNT_MISMATCH");
  });
  it("does not flag when the total matches", () => {
    expect(suggestTds({ ...base, totalPaise: toPaise(295000) }).flags).not.toContain("AMOUNT_MISMATCH");
  });
});

describe("current default rates", () => {
  it("194H commission is 2% (reduced from 5% on 1 Oct 2024)", () => {
    const r = suggestTds({ natureOfExpense: "commission", amountPaise: toPaise(100000), panPresent: true, rules });
    expect(r.ratePercent).toBe(2);
  });
});
