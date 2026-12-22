import OpenAI from "openai";
import { ExtractedInvoiceSchema, type ExtractedInvoice } from "./schema";

const MODEL = process.env.OPENAI_MODEL ?? "gpt-4o";

const SYSTEM_PROMPT = `You are an accounts-payable assistant for an Indian company.
Extract invoice details from the supplied document image. Return ONLY a JSON object.
- All amounts must be numbers in Indian Rupees (no currency symbols, no commas).
- vendorPan: the 10-character PAN if visible, else null.
- vendorGstin: the 15-character GSTIN if visible, else null.
- Extract bankName, bankAccountName, bankAccountNumber, and bankIfsc only when
  printed on the invoice; do not infer missing details. Use null when absent.
- Keep bankAccountNumber as a string to preserve leading zeroes.
- natureOfExpense: classify into one of exactly these keys when possible:
  contractor, professional_fees, technical_fees, commission, rent,
  rent_plant_machinery, purchase_of_goods. If unsure, give your best single guess.
- perFieldConfidence: an object mapping each field you fill to "high" or "low".
Use these exact JSON keys: vendorName, vendorPan, vendorGstin, bankName,
bankAccountName, bankAccountNumber, bankIfsc, invoiceNumber, invoiceDate,
taxableValueRupees, gstAmountRupees, totalAmountRupees, currency,
natureOfExpense, perFieldConfidence. If a field is not present, use null.`;

/** The known TDS nature keys, surfaced to the model and the review UI. */
export const NATURE_KEYS = [
  "contractor",
  "professional_fees",
  "technical_fees",
  "commission",
  "rent",
  "rent_plant_machinery",
  "purchase_of_goods",
] as const;

/**
 * Provider-neutral vision completer: given an image, return the model's raw
 * text (expected to contain a JSON object). Injectable so tests need no key
 * and so the provider can be swapped without touching callers.
 */
export type VisionCompleter = (input: {
  base64: string;
  mime: string;
  system: string;
  prompt: string;
}) => Promise<string>;

const openAiCompleter: VisionCompleter = async ({ base64, mime, system, prompt }) => {
  const client = new OpenAI();

  // PDFs go in as a `file` content part; images as `image_url`. The
  // OpenAI SDK types for this build don't yet include the `file` part,
  // so it's cast — the wire shape is what the API expects.
  const media = 
    mime === "application/pdf"
      ? ({
          type: "file",
          file: { filename: "invoice.pdf", file_data: `data:application/pdf;base64,${base64}` },
        } as unknown as OpenAI.Chat.Completions.ChatCompletionContentPart)
      : ({
          type: "image_url",
          image_url: { url: `data:${mime};base64,${base64}` },
        } as OpenAI.Chat.Completions.ChatCompletionContentPart);

  const response = await client.chat.completions.create({
    model: MODEL,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: system },
      { role: "user", content: [{ type: "text", text: prompt }, media] },
    ],
  });
  return response.choices[0]?.message?.content ?? "";
};

/**
 * Extract structured invoice data from an image buffer. `complete` defaults
 * to the OpenAI vision completer but can be injected in tests.
 */
export async function extractInvoice(
  fileBuffer: Buffer,
  mime: string,
  complete: VisionCompleter = openAiCompleter,
): Promise<ExtractedInvoice> {
  const base64 = fileBuffer.toString("base64");
  const raw = await complete({
    base64,
    mime,
    system: SYSTEM_PROMPT,
    prompt: "Extract this invoice as structured JSON.",
  });
  return ExtractedInvoiceSchema.parse(parseJsonLoose(raw));
}

/** Tolerate models that wrap JSON in prose or code fences. */
function parseJsonLoose(raw: string): unknown {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1]! : raw;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1) throw new Error("No JSON object in response");
  return JSON.parse(candidate.slice(start, end + 1));
}
