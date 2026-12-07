import { describe, it, expect } from "vitest";
import { toPaise, fromPaise, formatINR } from "@/lib/money";

describe("money", () => {
  it("converts rupees to paise as integers", () => {
    expect(toPaise(1234.56)).toBe(123456);
    expect(toPaise(0)).toBe(0);
    expect(toPaise(0.1 + 0.2)).toBe(30); // no float drift
  });

  it("converts paise back to rupees", () => {
    expect(fromPaise(123456)).toBe(1234.56);
    expect(fromPaise(0)).toBe(0);
  });

  it("formats paise as Indian rupees", () => {
    expect(formatINR(123456)).toBe("₹1,234.56");
    expect(formatINR(100000000)).toBe("₹10,00,000.00");
  });
});
