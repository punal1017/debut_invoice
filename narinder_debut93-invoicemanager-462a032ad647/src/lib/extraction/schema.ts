import { z } from "zod";

/** Confidence the model assigns per field, so the review UI can highlight
 * anything it was unsure about. */
const confidence = z.enum(["high", "low"]);

/**
 * Structured shape we ask Claude to return for an invoice. Amounts are in
 * RUPEES here (what appears on the invoice); the caller converts to paise
 * via toPaise before storage. natureOfExpense should map to a TDS rule
 * key, or be the model's best guess for HR to correct.
 */
export const ExtractedInvoiceSchema = z.object({
  vendorName: z.string().nullable(),
  vendorPan: z.string().nullable(),
  vendorGstin: z.string().nullable(),
  bankName: z.string().nullable(),
  bankAccountName: z.string().nullable(),
  bankAccountNumber: z.string().nullable(),
  bankIfsc: z.string().nullable(),
  invoiceNumber: z.string().nullable(),
  invoiceDate: z.string().nullable(),
  taxableValueRupees: z.number().nullable(),
  gstAmountRupees: z.number().nullable(),
  totalAmountRupees: z.number().nullable(),
  currency: z.string().default("INR"),
  natureOfExpense: z.string().nullable(),
  perFieldConfidence: z.record(z.string(), confidence).default({}),
});

export type ExtractedInvoice = z.infer<typeof ExtractedInvoiceSchema>;
