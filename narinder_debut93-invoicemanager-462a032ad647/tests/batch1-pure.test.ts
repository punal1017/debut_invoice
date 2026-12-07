import { describe, it, expect } from "vitest";
import { escapeHtml, paidEmail, approvalEmailHtml } from "@/lib/email-templates";
import { toPaise } from "@/lib/money";

describe("escapeHtml", () => {
  it("neutralises markup", () => {
    expect(escapeHtml(`<img src=x onerror="alert(1)">`)).toBe("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(escapeHtml("A & B's")).toBe("A &amp; B&#39;s");
  });
});

describe("paidEmail", () => {
  const base = {
    vendor: "Bright & Code",
    reference: "IT-2026-27-0001",
    cashPaise: toPaise(91525),
    grossPaise: toPaise(100000),
    tdsPaise: toPaise(8475),
    method: "NEFT",
    paymentRef: "UTR123",
    paidOn: new Date("2026-10-09T10:00:00+05:30"),
    fullyPaid: false,
    approvedUnpaidPaise: toPaise(50000),
    toApprovePaise: toPaise(145000),
  };

  it("a part payment says so and shows what was sent, settled and deducted", () => {
    const { subject, html } = paidEmail(base);
    expect(subject).toContain("IT-2026-27-0001");
    expect(subject).toMatch(/part payment/i);
    expect(html).toContain("₹91,525.00"); // cash sent
    expect(html).toContain("₹1,00,000.00"); // invoice value settled
    expect(html).toContain("₹8,475.00"); // TDS
    expect(html).toContain("NEFT");
    expect(html).toContain("UTR123");
    expect(html).toContain("9 Oct 2026");
  });

  it("shows what is still outstanding after a part payment", () => {
    const { html } = paidEmail(base);
    expect(html).toContain("₹50,000.00"); // approved, still to pay
    expect(html).toContain("₹1,45,000.00"); // still awaiting approval
  });

  it("a final payment says the invoice is paid in full, with no balances", () => {
    const { subject, html } = paidEmail({ ...base, fullyPaid: true, approvedUnpaidPaise: 0, toApprovePaise: 0 });
    expect(subject).toMatch(/paid in full/i);
    expect(html).not.toMatch(/still to pay|awaiting approval/i);
  });

  it("escapes the vendor name (it comes from AI-read invoice text)", () => {
    const { html } = paidEmail({ ...base, vendor: `<a href="https://evil.example">pay here</a>` });
    expect(html).not.toContain("<a href");
    expect(html).toContain("&lt;a href");
  });

  it("copes with missing optional details", () => {
    const { html } = paidEmail({ ...base, reference: null, paymentRef: null, method: null });
    expect(html).toContain("Bright &amp; Code");
    expect(html).not.toContain("null");
  });
});

describe("approvalEmailHtml", () => {
  it("escapes the summary and links to the approval page", () => {
    const html = approvalEmailHtml("https://x.test", "tok123", `<b>Evil</b> — ₹10`);
    expect(html).toContain("https://x.test/approve/tok123");
    expect(html).not.toContain("<b>Evil</b>");
    expect(html).toContain("&lt;b&gt;Evil&lt;/b&gt;");
  });
});
