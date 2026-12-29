# One image for the API, worker and realtime processes (the "backend" container runs all three via start-all.sh), plus a "seed" target
# that also carries tsx, the prisma CLI and the seed scripts.
FROM node:22-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app

FROM base AS deps
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci

FROM deps AS build
COPY . .
RUN npx prisma generate && npm run build

FROM deps AS prod-deps
RUN npm prune --omit=dev && npx prisma generate

# Seed target: full dependencies, compiled code, source and scripts.
FROM build AS seed
ENV NODE_ENV=production
CMD ["node", "scripts/seed-all.mjs"]

FROM base AS runtime
# Chromium renders invoices, confirmations, receipts and itineraries to PDF (without it they are stored as HTML).
# Fonts cover Latin and the rupee sign; Noto adds Indian scripts for names.
RUN apt-get update && apt-get install -y --no-install-recommends chromium fonts-dejavu-core fonts-noto-core && rm -rf /var/lib/apt/lists/*
ENV CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium
ENV NODE_ENV=production
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY start-all.sh ./start-all.sh
RUN sed -i 's/\r$//' start-all.sh && chmod 755 start-all.sh
# Writable by the non-root user; a named volume mounted here inherits this ownership.
RUN mkdir -p /data/whatsapp && chown node:node /data/whatsapp
USER node
EXPOSE 8000 8001
CMD ["/app/start-all.sh"]
