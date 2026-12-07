# syntax=docker/dockerfile:1

# Сборка веб-клиента Rewind: та же SPA, что открывает /s/<id>.
FROM node:22-alpine AS frontend
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY index.html vite.config.ts tsconfig.json tsconfig.app.json tsconfig.node.json ./
COPY public ./public
COPY src ./src
COPY CHANGELOG.md ./
ARG VITE_SHARE_BASE_URL=""
ENV VITE_SHARE_BASE_URL=${VITE_SHARE_BASE_URL}
RUN npm run build

# Сборка share-сервиса без runtime-зависимостей.
FROM node:22-alpine AS server
WORKDIR /app/share
COPY share/package.json share/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY share/tsconfig.json ./
COPY share/src ./src
RUN npm run build

FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app

RUN addgroup -S share && adduser -S share -G share

COPY --from=server /app/share/dist ./share/dist
COPY --from=frontend /app/dist ./dist
RUN mkdir -p /data && chown -R share:share /data

USER share
ENV SHARE_HOST=0.0.0.0 \
    SHARE_PORT=8080 \
    SHARE_DATA_DIR=/data \
    SHARE_STATIC_DIR=/app/dist

EXPOSE 8080
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8080/healthz').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "share/dist/index.js"]
