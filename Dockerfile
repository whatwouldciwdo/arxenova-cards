# Stage 1: Build all workspaces (@arxenova/engine, @arxenova/server, @arxenova/web)
# Using node:22-slim (glibc) for rock-solid Tailwind v4 / Rollup native binary compatibility on Linux.
FROM node:22-slim AS builder
WORKDIR /app
ENV NODE_OPTIONS="--dns-result-order=ipv4first"

COPY package.json tsconfig.base.json ./
COPY packages/engine/package.json packages/engine/tsconfig.json ./packages/engine/
COPY apps/server/package.json apps/server/tsconfig.json ./apps/server/
COPY apps/web/package.json apps/web/tsconfig.json ./apps/web/

# Single install pass (avoids Windows-lockfile missing Linux optional binaries & npm ci --workspace crash)
RUN npm install --no-audit --no-fund --fetch-retries=5 --fetch-retry-mintimeout=2000

COPY packages/engine ./packages/engine
COPY apps/server ./apps/server
COPY apps/web ./apps/web

RUN npm run build && npm prune --omit=dev --no-audit --no-fund

# Stage 2: Production runtime (zero network/npm install calls in runner!)
FROM node:22-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=4000
ENV NODE_OPTIONS="--dns-result-order=ipv4first"

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/engine/package.json ./packages/engine/package.json
COPY --from=builder /app/packages/engine/dist ./packages/engine/dist
COPY --from=builder /app/apps/server/package.json ./apps/server/package.json
COPY --from=builder /app/apps/server/dist ./apps/server/dist
COPY --from=builder /app/apps/web/package.json ./apps/web/package.json
COPY --from=builder /app/apps/web/dist ./apps/web/dist

EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "apps/server/dist/index.js"]
