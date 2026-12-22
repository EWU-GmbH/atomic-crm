# syntax=docker/dockerfile:1

FROM oven/bun:1-alpine AS builder
WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --ignore-scripts

COPY . .
ENV NODE_ENV=CI
RUN bun run build

FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/scripts/render-runtime-config.mjs ./scripts/render-runtime-config.mjs
COPY --from=builder /app/scripts/serve-dist.mjs ./scripts/serve-dist.mjs

EXPOSE 3000

CMD ["sh", "-c", "node scripts/render-runtime-config.mjs dist/config.js && exec node scripts/serve-dist.mjs"]
