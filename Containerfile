# Chatlab server image (ADR-022 item 5). Build with:
#   podman build --format docker -f Containerfile -t localhost/chatlab-server:dev .
# Stage 1 builds server and web; the runtime stage is distroless and runs as UID 65532.

FROM docker.io/library/node:22-bookworm-slim@sha256:7d44e1134e45410e9d513b5b0ca605e0d5b2140eee40fcf77e85f3dded87e4ce AS build
ENV COREPACK_HOME=/tmp/corepack CI=true
RUN corepack enable
WORKDIR /src
COPY . .
RUN pnpm install --frozen-lockfile \
 && pnpm --filter @chatlab/server build \
 && pnpm --filter @chatlab/web build \
 && pnpm --filter @chatlab/server deploy --prod --legacy /out \
 && cp -r apps/server/dist /out/dist \
 && cp -r apps/web/dist /out/web

FROM gcr.io/distroless/nodejs22-debian13:nonroot@sha256:c9dc1b97b3c2bf6cc2186429f2f074e6f3e47d44aca76a96bee6850e1beaf684
WORKDIR /app
COPY --from=build --chown=65532:65532 /out/node_modules ./node_modules
COPY --from=build --chown=65532:65532 /out/dist ./dist
COPY --from=build --chown=65532:65532 /out/web ./web
USER 65532
ENV NODE_ENV=production HOST=0.0.0.0 PORT=13000 WEB_ROOT=/app/web
EXPOSE 13000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["/nodejs/bin/node", "/app/dist/healthcheck.mjs"]
CMD ["/app/dist/serve.mjs"]
