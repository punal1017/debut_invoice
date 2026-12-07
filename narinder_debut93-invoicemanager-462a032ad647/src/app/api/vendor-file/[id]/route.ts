import { prisma } from "@/lib/db";
import { readUpload } from "@/lib/storage";
import { apiUser } from "@/lib/auth";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!(await apiUser(["HR", "ADMIN"]))) return new Response("Unauthorized", { status: 401 });
  const { id } = await params;
  const doc = await prisma.vendorDocument.findUnique({ where: { id } });
  if (!doc) return new Response("Not found", { status: 404 });
  const buffer = await readUpload(doc.filePath);
  return new Response(new Uint8Array(buffer), {
    headers: { "Content-Type": doc.fileMime, "Cache-Control": "private, no-store" },
  });
}
