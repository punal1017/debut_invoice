#!/usr/bin/env bash
set -e

echo "→ Applying database schema (prisma db push)…"
npx prisma db push --skip-generate

echo "→ Bringing earlier invoices into the approvals/payments model (idempotent)…"
node prisma/backfill-payments.mjs

# Seed initial users + TDS rules ONLY on a brand-new (empty) database.
if node prisma/needs-seed.mjs; then
  echo "→ Empty database — seeding initial users & TDS rules…"
  npx tsx prisma/seed.ts
else
  echo "→ Existing data found — skipping seed."
fi

echo "→ Starting Next.js on port ${PORT:-3000}…"
exec npm run start -- -p "${PORT:-3000}"
