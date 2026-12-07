import "./globals.css";
import type { ReactNode } from "react";
import { currentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Shell } from "@/app/Shell";

export const metadata = {
  title: "Debut Accounts — Invoice & TDS",
  description: "Upload, extract, approve, pay, and track invoices with TDS.",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const user = await currentUser();
  const pendingApprovals = user
    ? await prisma.submission.count({ where: { status: "PENDING_APPROVAL" } })
    : 0;

  return (
    <html lang="en">
      <body>
        <Shell
          user={user ? { name: user.name, role: user.role, email: user.email } : null}
          pendingApprovals={pendingApprovals}
        >
          {children}
        </Shell>
      </body>
    </html>
  );
}
