# Deploying Invoice Manager (Docker)

A Next.js + Prisma app. The app runs in a single container and connects to an
external PostgreSQL database; uploaded files live on a Docker volume.

## 1. Prerequisites
- Docker + Docker Compose on the server
- A PostgreSQL database and connection string
- A `.env` file next to `docker-compose.yml` (see below)

## 2. Create `.env`
Copy `.env.example` to `.env` and fill it in. Minimum for production:

```
# Secrets — change these to long random strings
SESSION_SECRET="<random 40+ chars>"
MAGIC_LINK_SECRET="<random 40+ chars>"

# Public URL of the deployed app (used in approval links & emails)
APP_BASE_URL="https://invoices.yourcompany.com"

# PostgreSQL connection string
DATABASE_URL="postgresql://user:password@host:5432/database?schema=public"

# AI extraction
OPENAI_API_KEY="sk-..."
OPENAI_MODEL="gpt-4o"

# Email (GoDaddy Professional Email example)
SMTP_HOST="smtpout.secureserver.net"
SMTP_PORT="465"
SMTP_SECURE="true"
SMTP_USER="accounts@yourcompany.com"
SMTP_PASS="<mailbox password>"
SMTP_FROM="Debut Accounts <accounts@yourcompany.com>"
```

Notes:
- `DATABASE_URL` is required. Compose passes it through to the app container;
  keep the credential in `.env` or your deployment's secret manager.
- WhatsApp vars are optional (Phase 2); leave blank.

## 3. Build & run
```bash
docker compose up -d --build
```
On first boot the container automatically:
1. applies the DB schema (`prisma db push`),
2. seeds initial logins + TDS rules **only if the DB is empty**,
3. starts the app on port 3000.

The app is then at `http://<server>:3000`. Put your reverse proxy (nginx/Traefik)
in front for HTTPS and point it at port 3000.

## 4. Seeded logins (change these immediately)
All seeded with password `changeme`:
- `narinder@debutinfotech.com` — Admin
- `hr@debutinfotech.com` — HR
- `daljit@debutinfotech.com` — Approver
- `uploader@debutinfotech.com` — Uploader

(Update emails/passwords in `prisma/seed.ts` before first deploy if you want
different accounts, or change them in the DB afterwards.)

## 5. Operations
```bash
docker compose logs -f app        # view logs
docker compose restart app        # restart
docker compose up -d --build      # deploy a new version (data is preserved)
docker compose down               # stop (volumes/data kept)
```

Uploaded files live in the named volume `uploads`. Back up that volume and your
PostgreSQL database using the respective storage/provider backup tools.
