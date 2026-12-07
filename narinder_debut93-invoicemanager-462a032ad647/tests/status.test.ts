import { describe, it, expect } from "vitest";
import { canTransition } from "@/lib/workflow/status";

describe("workflow status machine", () => {
  it("allows the happy-path transitions", () => {
    expect(canTransition("DRAFT", "EXTRACTING")).toBe(true);
    expect(canTransition("EXTRACTING", "PENDING_HR_REVIEW")).toBe(true);
    expect(canTransition("PENDING_HR_REVIEW", "PENDING_APPROVAL")).toBe(true);
    expect(canTransition("PENDING_APPROVAL", "APPROVED")).toBe(true);
    expect(canTransition("PENDING_APPROVAL", "REJECTED")).toBe(true);
    expect(canTransition("APPROVED", "READY_TO_PAY")).toBe(true);
    expect(canTransition("READY_TO_PAY", "PAID")).toBe(true);
  });

  it("allows HR send-back and extraction failure", () => {
    expect(canTransition("PENDING_APPROVAL", "PENDING_HR_REVIEW")).toBe(true);
    expect(canTransition("EXTRACTING", "PENDING_HR_REVIEW")).toBe(true);
  });

  it("rejects illegal jumps", () => {
    expect(canTransition("DRAFT", "APPROVED")).toBe(false);
    expect(canTransition("APPROVED", "REJECTED")).toBe(false);
    expect(canTransition("PAID", "READY_TO_PAY")).toBe(false);
    expect(canTransition("REJECTED", "APPROVED")).toBe(false);
  });
});

describe("partial approval / payment statuses", () => {
  it("a payment can finish the invoice or leave it partly paid", () => {
    expect(canTransition("READY_TO_PAY", "PAID")).toBe(true);
    expect(canTransition("READY_TO_PAY", "PARTLY_PAID")).toBe(true);
  });
  it("HR can request approval for the balance of a partly paid invoice", () => {
    expect(canTransition("PARTLY_PAID", "PENDING_APPROVAL")).toBe(true);
  });
  it("an invoice can be closed short from partly paid, or when a later request is declined", () => {
    expect(canTransition("PARTLY_PAID", "CLOSED")).toBe(true);
    expect(canTransition("PENDING_APPROVAL", "CLOSED")).toBe(true);
  });
  it("final states stay final", () => {
    for (const s of ["PAID", "CLOSED", "REJECTED"] as const) {
      for (const to of ["PENDING_APPROVAL", "APPROVED", "READY_TO_PAY", "PARTLY_PAID", "PAID", "CLOSED"] as const) {
        expect(canTransition(s, to)).toBe(false);
      }
    }
  });
  it("cannot skip approval or jump straight to partly paid", () => {
    expect(canTransition("PENDING_APPROVAL", "PARTLY_PAID")).toBe(false);
    expect(canTransition("APPROVED", "PARTLY_PAID")).toBe(false);
    expect(canTransition("PENDING_HR_REVIEW", "READY_TO_PAY")).toBe(false);
  });
});
