/**
 * TDS rules. These are the DEFAULTS used to seed the editable `TdsRule`
 * table (spec §5.3). Rates must never be hardcoded in engine logic — the
 * engine always receives rules as input so Admin can update them from
 * Settings when the law changes.
 *
 * Reflects resident-payee rates as of FY 2026-27. The Income-tax Act, 2025
 * (in force from 1 April 2026) moved these under section 393 with payment
 * codes; rates and thresholds were carried over, so the familiar 194x labels
 * are kept here. Have your CA confirm before relying on these for filing.
 *
 * thresholdAnnualPaise is advisory: the engine flags a single invoice below
 * it but still suggests a deduction, leaving the call to HR (we do not track
 * a vendor's cumulative payments for the year).
 */
import { toPaise } from "@/lib/money";

export interface TdsRule {
  natureOfExpense: string;
  section: string;
  ratePercent: number;
  /** Lower rate when the payee is an individual or HUF (PAN 4th letter P/H). Only 194C has one. */
  ratePercentIndividual?: number | null;
  thresholdAnnualPaise: number;
}

export const NO_PAN_RATE_PERCENT = 20;

export const DEFAULT_TDS_RULES: TdsRule[] = [
  // 194C: 1% individual/HUF, 2% others. Threshold ₹30,000 single / ₹1,00,000 aggregate.
  { natureOfExpense: "contractor", section: "194C", ratePercent: 2, ratePercentIndividual: 1, thresholdAnnualPaise: toPaise(30000) },
  // 194J: 10% professional, 2% technical. Threshold ₹50,000 (raised from ₹30,000 on 1 Apr 2025).
  { natureOfExpense: "professional_fees", section: "194J", ratePercent: 10, thresholdAnnualPaise: toPaise(50000) },
  { natureOfExpense: "technical_fees", section: "194J", ratePercent: 2, thresholdAnnualPaise: toPaise(50000) },
  // 194H: 2% since 1 Oct 2024 (was 5%). Threshold ₹20,000 (raised from ₹15,000 on 1 Apr 2025).
  { natureOfExpense: "commission", section: "194H", ratePercent: 2, thresholdAnnualPaise: toPaise(20000) },
  // 194I: 10% land/building/furniture, 2% plant & machinery. Threshold ₹6,00,000/yr (₹50,000/month).
  { natureOfExpense: "rent", section: "194I", ratePercent: 10, thresholdAnnualPaise: toPaise(600000) },
  { natureOfExpense: "rent_plant_machinery", section: "194I", ratePercent: 2, thresholdAnnualPaise: toPaise(600000) },
  // 194Q: 0.1% on purchases above ₹50 lakh per seller per year (buyer turnover > ₹10 crore).
  { natureOfExpense: "purchase_of_goods", section: "194Q", ratePercent: 0.1, thresholdAnnualPaise: toPaise(5000000) },
];
