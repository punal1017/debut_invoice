import { prisma } from "@/lib/db";

export const DEFAULT_CATEGORIES = [
  { name: "Infra", code: "INFRA" },
  { name: "IT", code: "IT" },
];

/** Production databases are not re-seeded, so create the defaults the first
 * time the list is needed and still empty. */
export async function ensureDefaultCategories(): Promise<void> {
  if ((await prisma.category.count()) > 0) return;
  await prisma.category.createMany({
    data: DEFAULT_CATEGORIES.map((c, i) => ({ ...c, sortOrder: i })),
    skipDuplicates: true,
  });
}

export async function listActiveCategories() {
  await ensureDefaultCategories();
  return prisma.category.findMany({ where: { active: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
}

/** Short reference code from a category name, made unique ("IT", "IT2", …). */
export async function uniqueCategoryCode(name: string): Promise<string> {
  const base = name.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10) || "CAT";
  let code = base;
  for (let n = 2; await prisma.category.findUnique({ where: { code } }); n++) code = `${base}${n}`;
  return code;
}
