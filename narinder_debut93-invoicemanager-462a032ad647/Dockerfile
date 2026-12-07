# syntax=docker/dockerfile:1

# ---------- Builder ----------
FROM node:22-bookworm-slim AS builder
WORKDIR /app

# OpenSSL is required by Prisma's query engine.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*

# Install dependencies (including dev deps needed to build).
COPY package.json package-lock.json .npmrc ./
RUN npm ci

# Copy source and build.
COPY . .
RUN npx prisma generate
# A dummy DATABASE_URL just satisfies build-time env reads; no DB is touched
# (all data pages are dynamic and only query at request time).
ENV DATABASE_URL="file:/tmp/build.db"
RUN npm run build

# ---------- Runner ----------
FROM node:22-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000

RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*

# Bring the fully built app (incl. node_modules + generated Prisma client).
COPY --from=builder /app ./

# Persisted directories (mount volumes here).
RUN mkdir -p /data /app/uploads

COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh

EXPOSE 3000
ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
