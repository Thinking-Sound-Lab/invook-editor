# syntax=docker/dockerfile:1.7
# SPDX-FileCopyrightText: 2026 Invook contributors
# SPDX-License-Identifier: Apache-2.0
#
# The web app for local runs in Docker. Production serves a static export from
# CloudFront instead (docs/deploy.md).
# Browser settings are baked in at build time:
#   docker build -f apps/web/Dockerfile \
#     --build-arg NEXT_PUBLIC_INVOOK_ORIGIN=http://127.0.0.1:3000 -t invook-web .

FROM node:22-bookworm-slim
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    CI=1 \
    TURBO_TELEMETRY_DISABLED=1 \
    NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /repo
COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm install --frozen-lockfile
ARG NEXT_PUBLIC_INVOOK_ORIGIN=http://127.0.0.1:3000
ARG NEXT_PUBLIC_SUPABASE_URL=
ARG NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY=
ENV NEXT_PUBLIC_INVOOK_ORIGIN=$NEXT_PUBLIC_INVOOK_ORIGIN \
    NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL \
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY \
    NEXT_PUBLIC_SUPABASE_ANON_KEY=$NEXT_PUBLIC_SUPABASE_ANON_KEY
RUN pnpm exec turbo run build --filter=@invook/web...
WORKDIR /repo/apps/web
EXPOSE 3000
LABEL org.opencontainers.image.title="invook-web" \
      org.opencontainers.image.licenses="Apache-2.0"
CMD ["pnpm", "exec", "next", "start", "-H", "0.0.0.0", "-p", "3000"]
