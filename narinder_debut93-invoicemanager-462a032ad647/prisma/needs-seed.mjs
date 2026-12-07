// Exit 0 (success) if the database has no users and should be seeded;
// exit 1 if data already exists. Used by docker-entrypoint.sh.
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
let count = 0;
try {
  count = await prisma.user.count();
} catch {
  count = 0; // table may not exist yet on first boot
} finally {
  await prisma.$disconnect();
}
process.exit(count > 0 ? 1 : 0);
