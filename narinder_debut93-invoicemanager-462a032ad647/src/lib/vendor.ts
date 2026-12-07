import { prisma } from "@/lib/db";

/**
 * Find an existing vendor that matches the given identifiers, or create a
 * new vendor record. Matching precedence: PAN, then GSTIN, then exact name
 * (case-insensitive). Returns the vendor id. Newly created vendors are
 * seeded with whatever identifiers we have; HR completes bank details later
 * on the vendor profile.
 */
export async function findOrCreateVendor(input: {
  name?: string | null;
  pan?: string | null;
  gstin?: string | null;
}): Promise<string | null> {
  const name = input.name?.trim();
  const pan = input.pan?.trim().toUpperCase() || null;
  const gstin = input.gstin?.trim().toUpperCase() || null;

  if (!name && !pan && !gstin) return null;

  // Try PAN, then GSTIN, then name.
  let vendor =
    (pan && (await prisma.vendor.findFirst({ where: { pan } }))) ||
    (gstin && (await prisma.vendor.findFirst({ where: { gstin } }))) ||
    (name && (await prisma.vendor.findFirst({ where: { name: { equals: name } } }))) ||
    null;

  if (vendor) {
    // Backfill any identifiers we now know but the vendor lacked.
    const data: Record<string, string> = {};
    if (pan && !vendor.pan) data.pan = pan;
    if (gstin && !vendor.gstin) data.gstin = gstin;
    if (Object.keys(data).length) {
      vendor = await prisma.vendor.update({ where: { id: vendor.id }, data });
    }
    return vendor.id;
  }

  const created = await prisma.vendor.create({
    data: { name: name || pan || gstin || "Unknown vendor", pan, gstin },
  });
  return created.id;
}
