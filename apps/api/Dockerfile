# syntax=docker/dockerfile:1.7
# SPDX-FileCopyrightText: 2026 Invook contributors
# SPDX-License-Identifier: Apache-2.0
#
# The API with ffmpeg beside it: the agent, uploads, analysis and rendering.
# Build from the repository root:
#   docker build -f apps/api/Dockerfile -t invook-api .
#
# ffmpeg comes from Debian's package here, which is quick to build. The image
# therefore carries GPL-2.0-or-later ffmpeg as a separate program. The pinned
# 8.1.3 build in third_party/ffmpeg replaces it for releases.

FROM node:22-bookworm-slim AS build
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    CI=1 \
    TURBO_TELEMETRY_DISABLED=1 \
    NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /repo
COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm install --frozen-lockfile
RUN pnpm exec turbo run build --filter=@invook/api...
# A self-contained copy of the API with only its production dependencies.
RUN pnpm deploy --legacy --filter=@invook/api --prod /out/api

FROM node:22-bookworm-slim AS runtime
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
    && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production \
    INVOOK_FFMPEG=/usr/bin/ffmpeg \
    PORT=3000
WORKDIR /app
COPY --from=build --chown=node:node /out/api ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:3000/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
LABEL org.opencontainers.image.title="invook-api" \
      org.opencontainers.image.licenses="Apache-2.0 AND GPL-2.0-or-later"
CMD ["node", "dist/bin.js"]
