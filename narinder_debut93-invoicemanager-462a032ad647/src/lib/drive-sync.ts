import { prisma } from "./db";
import { readUpload } from "./storage";
import { driveConfigured, uploadToDrive, renameDriveFile } from "./drive";
import { fileNameFor } from "./filename-load";

/**
 * Copy an invoice to Google Drive (once). Never throws: a Drive problem must not
 * block the invoice workflow. The outcome is stored so HR can see and retry it.
 */
export async function syncToDrive(submissionId: string): Promise<void> {
  if (!driveConfigured()) return;
  try {
    const s = await prisma.submission.findUnique({ where: { id: submissionId }, });
    if (!s || s.driveFileId) return;
    const data = await readUpload(s.filePath);
    const file = await uploadToDrive({ name: (await fileNameFor(s.id)) ?? "invoice", mime: s.fileMime, data });
    await prisma.submission.update({ where: { id: s.id }, data: { driveFileId: file.id, driveUrl: file.url, driveError: null } });
  } catch (e) {
    await prisma.submission.update({ where: { id: submissionId }, data: { driveError: (e instanceof Error ? e.message : String(e)).slice(0, 300) } }).catch(() => {});
  }
}

/** After a payment: bring the Drive copy's name up to date. Never throws. */
export async function renameDriveCopy(submissionId: string): Promise<void> {
  if (!driveConfigured()) return;
  try {
    const s = await prisma.submission.findUnique({ where: { id: submissionId }, select: { driveFileId: true } });
    const name = await fileNameFor(submissionId);
    if (s?.driveFileId && name) await renameDriveFile(s.driveFileId, name);
  } catch (e) {
    await prisma.submission.update({ where: { id: submissionId }, data: { driveError: (e instanceof Error ? e.message : String(e)).slice(0, 300) } }).catch(() => {});
  }
}
