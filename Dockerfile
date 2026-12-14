# Stage 1: Build all workspaces (@arxenova/engine, @arxenova/server, @arxenova/web)
FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/engine/package.json packages/engine/tsconfig.json ./packages/engine/
COPY apps/server/package.json apps/server/tsconfig.json ./apps/server/
COPY apps/web/package.json apps/web/tsconfig.json ./apps/web/

RUN npm ci

COPY packages/engine ./packages/engine
COPY apps/server ./apps/server
COPY apps/web ./apps/web

RUN npm run build

# Stage 2: Production runtime (single server serving API + Socket.IO + static React SPA)
FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=4000

COPY package.json package-lock.json ./
COPY packages/engine/package.json ./packages/engine/
COPY apps/server/package.json ./apps/server/
COPY apps/web/package.json ./apps/web/

RUN npm ci --omit=dev --workspace=@arxenova/engine --workspace=@arxenova/server --include-workspace-root

COPY --from=builder /app/packages/engine/dist ./packages/engine/dist
COPY --from=builder /app/apps/server/dist ./apps/server/dist
COPY --from=builder /app/apps/web/dist ./apps/web/dist

EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:4000/api/health || exit 1

CMD ["node", "apps/server/dist/index.js"]
