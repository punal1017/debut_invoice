/**
 * Pure TDS suggestion engine (spec §5.3). No I/O. Always returns a
 * SUGGESTION that HR confirms — it never finalises TDS on its own.
 *
 * Money model (all integer paise):
 *   deductible base = taxable value (GST excluded when shown separately on
 *                     the invoice — CBDT Circular 23/2017)
 *   gross payable   = taxable value + GST
 *   net payable     = gross payable − TDS   (what the vendor is actually paid)
 */
import type { TdsRule } from "@/lib/tds/rules";
import { NO_PAN_RATE_PERCENT } from "@/lib/tds/rules";

export interface TdsInput {
  natureOfExpense: string;
  /** Taxable value of the invoice, excluding GST. This is the TDS base. */
  amountPaise: number;
  /** GST charged separately on the invoice (CGST+SGST+IGST). Default 0. */
  gstPaise?: number;
  /** Invoice total as printed, used only to cross-check taxable + GST. */
  totalPaise?: number | null;
  panPresent: boolean;
  /** The vendor's PAN, used to infer the payee type (4th letter). */
  pan?: string | null;
  rules: TdsRule[];
}

export type TdsFlag =
  | "NO_PAN_20PCT"
  | "UNKNOWN_NATURE"
  | "BELOW_THRESHOLD"
  | "AMOUNT_MISMATCH";

export interface TdsSuggestion {
  section: string;
  ratePercent: number;
  deductibleBasePaise: number;
  tdsAmountPaise: number;
  /** taxable value + GST, before TDS. */
  grossPayablePaise: number;
  /** gross payable − TDS: the amount to pay the vendor. */
  netPayablePaise: number;
  flags: TdsFlag[];
  isSuggestionOnly: true;
}

/** Tolerance when comparing taxable + GST with the printed total (₹1, for rounding). */
const MISMATCH_TOLERANCE_PAISE = 100;

/** PAN's 4th letter encodes the holder type: P = individual, H = HUF, C = company, F = firm, … */
export function isIndividualOrHuf(pan?: string | null): boolean {
  const c = pan?.trim().toUpperCase()[3];
  return c === "P" || c === "H";
}

export function suggestTds(input: TdsInput): TdsSuggestion {
  const { natureOfExpense, amountPaise, panPresent, pan, rules } = input;
  const gstPaise = input.gstPaise ?? 0;
  const grossPayablePaise = amountPaise + gstPaise;
  const flags: TdsFlag[] = [];

  if (
    input.totalPaise != null &&
    Math.abs(grossPayablePaise - input.totalPaise) > MISMATCH_TOLERANCE_PAISE
  ) {
    flags.push("AMOUNT_MISMATCH");
  }

  const rule = rules.find((r) => r.natureOfExpense === natureOfExpense);

  if (!rule) {
    flags.push("UNKNOWN_NATURE");
    return {
      section: "",
      ratePercent: 0,
      deductibleBasePaise: amountPaise,
      tdsAmountPaise: 0,
      grossPayablePaise,
      netPayablePaise: grossPayablePaise,
      flags,
      isSuggestionOnly: true,
    };
  }

  if (amountPaise < rule.thresholdAnnualPaise) {
    flags.push("BELOW_THRESHOLD");
  }

  // Payee-type rate (194C: 1% for individual/HUF) when the rule defines one.
  let ratePercent =
    rule.ratePercentIndividual != null && isIndividualOrHuf(pan)
      ? rule.ratePercentIndividual
      : rule.ratePercent;

  // Missing/invalid PAN forces the higher-of / 20% rule (206AA).
  if (!panPresent) {
    ratePercent = Math.max(rule.ratePercent, NO_PAN_RATE_PERCENT);
    flags.push("NO_PAN_20PCT");
  }

  const tdsAmountPaise = Math.round((amountPaise * ratePercent) / 100);

  return {
    section: rule.section,
    ratePercent,
    deductibleBasePaise: amountPaise,
    tdsAmountPaise,
    grossPayablePaise,
    netPayablePaise: grossPayablePaise - tdsAmountPaise,
    flags,
    isSuggestionOnly: true,
  };
}
