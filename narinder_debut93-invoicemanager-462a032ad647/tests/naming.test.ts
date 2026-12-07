import { describe, it, expect } from "vitest";
import {
  DEFAULT_NAMING_PATTERN,
  financialYear,
  renderReference,
  validatePattern,
  referenceToFilename,
} from "@/lib/naming";

describe("financialYear (India: April to March, in IST)", () => {
  it("March belongs to the year that started the previous April", () => {
    expect(financialYear(new Date("2026-03-31T10:00:00+05:30"))).toBe("2025-26");
  });
  it("April 1st starts the new year", () => {
    expect(financialYear(new Date("2026-04-01T10:00:00+05:30"))).toBe("2026-27");
  });
  it("uses IST, not UTC, at the boundary", () => {
    // 00:00 IST on 1 April is 18:30 UTC on 31 March — still the NEW year in India.
    expect(financialYear(new Date("2026-03-31T18:30:00Z"))).toBe("2026-27");
    // 23:59 IST on 31 March is 18:29 UTC the same day — still the OLD year.
    expect(financialYear(new Date("2026-03-31T18:29:00Z"))).toBe("2025-26");
  });
  it("pads the closing year", () => {
    expect(financialYear(new Date("2099-06-01T00:00:00+05:30"))).toBe("2099-00");
  });
});

describe("renderReference", () => {
  const date = new Date("2026-10-09T12:00:00+05:30");

  it("renders the default pattern", () => {
    expect(DEFAULT_NAMING_PATTERN).toBe("{CAT}-{FY}-{SEQ:4}");
    const r = renderReference(DEFAULT_NAMING_PATTERN, { categoryCode: "IT", date, seq: 1 });
    expect(r.reference).toBe("IT-2026-27-0001");
  });

  it("the counter scope is the pattern with everything but the number filled in", () => {
    const a = renderReference(DEFAULT_NAMING_PATTERN, { categoryCode: "IT", date, seq: 1 });
    const b = renderReference(DEFAULT_NAMING_PATTERN, { categoryCode: "IT", date, seq: 99 });
    const infra = renderReference(DEFAULT_NAMING_PATTERN, { categoryCode: "INFRA", date, seq: 1 });
    const nextFy = renderReference(DEFAULT_NAMING_PATTERN, {
      categoryCode: "IT",
      date: new Date("2027-04-02T10:00:00+05:30"),
      seq: 1,
    });
    expect(a.scope).toBe(b.scope); // same category + FY share a counter
    expect(a.scope).not.toBe(infra.scope); // categories count separately
    expect(a.scope).not.toBe(nextFy.scope); // counter restarts each financial year
  });

  it("supports year, month and vendor tokens", () => {
    const r = renderReference("{CAT}/{YYYY}{MM}/{VENDOR}/{SEQ:3}", {
      categoryCode: "INFRA",
      vendorName: "Bright & Code Pvt. Ltd",
      date,
      seq: 7,
    });
    expect(r.reference).toBe("INFRA/202610/BRIGHTCO/007");
  });

  it("falls back when the vendor is unknown", () => {
    const r = renderReference("{VENDOR}-{SEQ:2}", { categoryCode: "IT", vendorName: null, date, seq: 3 });
    expect(r.reference).toBe("NA-03");
  });

  it("never truncates a number that outgrows its padding", () => {
    expect(renderReference("{SEQ:4}", { categoryCode: "IT", date, seq: 12345 }).reference).toBe("12345");
  });

  it("strips anything unsafe from category and vendor text", () => {
    const r = renderReference("{CAT}-{VENDOR}-{SEQ}", {
      categoryCode: "i/t #1",
      vendorName: "../../etc",
      date,
      seq: 1,
    });
    expect(r.reference).not.toMatch(/[#\s.]/);
    expect(r.reference).toBe("IT1-ETC-0001");
  });
});

describe("validatePattern", () => {
  it("accepts good patterns", () => {
    expect(validatePattern("{CAT}-{FY}-{SEQ:4}")).toBeNull();
    expect(validatePattern("INV/{YYYY}/{SEQ}")).toBeNull();
  });
  it("requires exactly one running number so names cannot collide", () => {
    expect(validatePattern("{CAT}-{FY}")).toMatch(/running number/i);
    expect(validatePattern("{SEQ}-{SEQ}")).toMatch(/running number/i);
  });
  it("rejects unknown placeholders", () => {
    expect(validatePattern("{CAT}-{NOPE}-{SEQ}")).toMatch(/unknown/i);
  });
  it("rejects unsafe characters and absurd lengths", () => {
    expect(validatePattern("{SEQ}<script>")).toMatch(/characters/i);
    expect(validatePattern("{SEQ}" + "A".repeat(80))).toMatch(/long/i);
    expect(validatePattern("")).toMatch(/empty|running number/i);
  });
  it("limits the padding width", () => {
    expect(validatePattern("{SEQ:12}")).toMatch(/width|1.*8/i);
  });
});

describe("referenceToFilename", () => {
  it("makes the reference safe to use as a file name", () => {
    expect(referenceToFilename("IT/2026-27/0001", "application/pdf")).toBe("IT-2026-27-0001.pdf");
    expect(referenceToFilename("IT-2026-27-0001", "image/jpeg")).toBe("IT-2026-27-0001.jpg");
    expect(referenceToFilename("IT-2026-27-0001", "image/png")).toBe("IT-2026-27-0001.png");
  });
  it("falls back to .bin for unknown types", () => {
    expect(referenceToFilename("X-1", "application/x-weird")).toBe("X-1.bin");
  });
});
