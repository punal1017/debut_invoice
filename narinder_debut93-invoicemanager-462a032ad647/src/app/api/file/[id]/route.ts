import { prisma } from "@/lib/db";
import { readUpload } from "@/lib/storage";
import { apiUser, checkApprovalToken } from "@/lib/auth";
import { fileNameFor } from "@/lib/filename-load";

/**
 * Serves an uploaded invoice. Allowed for: HR/Admin/Approver (logged in), the
 * person who uploaded it, or anyone holding a valid approval link for exactly
 * this invoice (?t=<token>) — the approver opens the emailed link without
 * logging in and still needs to see the invoice.
 */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const submission = await prisma.submission.findUnique({ where: { id } });
  if (!submission) return new Response("Not found", { status: 404 });

  const user = await apiUser();
  let allowed =
    !!user && (["HR", "ADMIN", "APPROVER"].includes(user.role) || user.id === submission.submitterId);

  if (!allowed) {
    const token = new URL(req.url).searchParams.get("t");
    if (token) {
      const check = await checkApprovalToken(token);
      allowed = check.ok && check.submissionId === id;
    }
  }
  if (!allowed) return new Response("Unauthorized", { status: 401 });

  const buffer = await readUpload(submission.filePath);
  const downloadName = submission.reference ? await fileNameFor(id) : null;
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": submission.fileMime,
      "Cache-Control": "private, no-store",
      // Once HR has confirmed the invoice, name the download the way HR files it.
      ...(downloadName ? { "Content-Disposition": `inline; filename="${downloadName.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "'")}"` } : {}),
    },
  });
}
