import { prisma } from "@/lib/db";
import type { Prisma, PrismaClient } from "@prisma/client";
import { canTransition, type Status } from "@/lib/workflow/status";

/** Either the normal client or a transaction handle. */
export type Db = PrismaClient | Prisma.TransactionClient;

/**
 * Move a submission to a new status using the given client (so it can run
 * inside a larger transaction), enforcing the legal-transition guard and
 * appending an AuditLog entry. Throws on an illegal transition so callers
 * never silently corrupt the workflow.
 */
export async function transitionWith(
  db: Db,
  submissionId: string,
  to: Status,
  opts: { actorId?: string; note?: string } = {},
): Promise<void> {
  const submission = await db.submission.findUniqueOrThrow({ where: { id: submissionId } });
  const from = submission.status as Status;

  if (!canTransition(from, to)) {
    throw new Error(`Illegal transition ${from} -> ${to} for ${submissionId}`);
  }

  await db.submission.update({ where: { id: submissionId }, data: { status: to } });
  await db.auditLog.create({
    data: { submissionId, actorId: opts.actorId, fromStatus: from, toStatus: to, note: opts.note },
  });
}

/** Standalone version: one transition, atomically. */
export async function transition(
  submissionId: string,
  to: Status,
  opts: { actorId?: string; note?: string } = {},
): Promise<void> {
  await prisma.$transaction((tx) => transitionWith(tx, submissionId, to, opts));
}
