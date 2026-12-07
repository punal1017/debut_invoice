import { prisma } from "@/lib/db";
import type { TdsRule } from "@/lib/tds/rules";

/** Active TDS rules from the database, in the shape the pure engine expects. */
export async function loadTdsRules(): Promise<TdsRule[]> {
  const rows = await prisma.tdsRule.findMany({ where: { active: true } });
  return rows.map((r) => ({
    natureOfExpense: r.natureOfExpense,
    section: r.section,
    ratePercent: r.ratePercent,
    ratePercentIndividual: r.ratePercentIndividual,
    thresholdAnnualPaise: r.thresholdAnnualPaise,
  }));
}
