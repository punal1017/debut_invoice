import { prisma } from "@/lib/db";
import { Prisma } from "@prisma/client";
import { DEFAULT_NAMING_PATTERN, renderReference } from "@/lib/naming";
import { getSetting, NAMING_PATTERN_KEY } from "@/lib/settings";

/** Next running number for a scope. One atomic statement, so two invoices
 * confirmed at the same instant can never receive the same number. */
export async function nextSequence(scope: string): Promise<number> {
  const rows = await prisma.$queryRaw<{ value: number }[]>`
    INSERT INTO "NamingSequence" (scope, value) VALUES (${scope}, 1)
    ON CONFLICT (scope) DO UPDATE SET value = "NamingSequence".value + 1
    RETURNING value`;
  return Number(rows[0]!.value);
}

/**
 * Give an invoice its reference (e.g. IT-2026-27-0001). Idempotent: an invoice
 * that already has one keeps it, so re-confirming never renumbers it.
 */
export async function assignReference(submissionId: string): Promise<string> {
  const sub = await prisma.submission.findUniqueOrThrow({
    where: { id: submissionId },
    include: { category: true, extracted: true },
  });
  if (sub.reference) return sub.reference;

  const pattern = await getSetting(NAMING_PATTERN_KEY, DEFAULT_NAMING_PATTERN);
  const ctx = {
    categoryCode: sub.category?.code ?? "GEN",
    vendorName: sub.extracted?.vendorName,
    date: new Date(),
  };
  const { scope } = renderReference(pattern, ctx);

  // A unique clash is only possible if the pattern was changed to one that
  // reproduces an older name; take the next number and try again.
  for (let attempt = 0; attempt < 5; attempt++) {
    const { reference } = renderReference(pattern, { ...ctx, seq: await nextSequence(scope) });
    try {
      const done = await prisma.submission.updateMany({
        where: { id: submissionId, reference: null },
        data: { reference },
      });
      if (done.count === 0) {
        // Another request assigned one first — return theirs.
        return (await prisma.submission.findUniqueOrThrow({ where: { id: submissionId } })).reference!;
      }
      return reference;
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e;
    }
  }
  throw new Error("Could not allocate a unique invoice reference");
}
