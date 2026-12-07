import { PrismaClient } from "@prisma/client";
import { DEFAULT_TDS_RULES } from "../src/lib/tds/rules";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  // Seed TDS rules (editable later by Admin).
  for (const rule of DEFAULT_TDS_RULES) {
    await prisma.tdsRule.upsert({
      where: { natureOfExpense: rule.natureOfExpense },
      update: {
        section: rule.section,
        ratePercent: rule.ratePercent,
        ratePercentIndividual: rule.ratePercentIndividual ?? null,
        thresholdAnnualPaise: rule.thresholdAnnualPaise,
      },
      create: {
        natureOfExpense: rule.natureOfExpense,
        section: rule.section,
        ratePercent: rule.ratePercent,
        ratePercentIndividual: rule.ratePercentIndividual ?? null,
        thresholdAnnualPaise: rule.thresholdAnnualPaise,
      },
    });
  }

  // Seed an initial admin/HR user for first login.
  const adminEmail = "narinder@debutinfotech.com";
  await prisma.user.upsert({
    where: { email: adminEmail },
    update: {},
    create: {
      email: adminEmail,
      name: "Narinder",
      role: "ADMIN",
      passwordHash: await bcrypt.hash("changeme", 10),
    },
  });

  // Approver: can log into the portal AND use magic links.
  await prisma.user.upsert({
    where: { email: "daljit@debutinfotech.com" },
    update: { passwordHash: await bcrypt.hash("changeme", 10) },
    create: {
      email: "daljit@debutinfotech.com",
      name: "Daljit Singh",
      role: "APPROVER",
      passwordHash: await bcrypt.hash("changeme", 10),
    },
  });

  // HR user.
  await prisma.user.upsert({
    where: { email: "hr@debutinfotech.com" },
    update: {},
    create: {
      email: "hr@debutinfotech.com",
      name: "HR Team",
      role: "HR",
      passwordHash: await bcrypt.hash("changeme", 10),
    },
  });

  // Uploader (regular employee / whoever drops invoices).
  await prisma.user.upsert({
    where: { email: "uploader@debutinfotech.com" },
    update: {},
    create: {
      email: "uploader@debutinfotech.com",
      name: "Invoice Uploader",
      role: "SUBMITTER",
      passwordHash: await bcrypt.hash("changeme", 10),
    },
  });

  console.log("Seed complete. Logins (all password 'changeme'):");
  console.log("  ADMIN     narinder@debutinfotech.com");
  console.log("  HR        hr@debutinfotech.com");
  console.log("  APPROVER  daljit@debutinfotech.com");
  console.log("  SUBMITTER uploader@debutinfotech.com");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
