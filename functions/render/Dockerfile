# SPDX-FileCopyrightText: 2026 Invook contributors
# SPDX-License-Identifier: Apache-2.0

# Local graphics renderer. Build the ffmpeg image first, from the repository root:
#   third_party/ffmpeg/build.sh
#   docker build -f functions/render/Dockerfile -t invook-render:local .
#
# The image is Apache-2.0 code plus the GPL ffmpeg binaries it copies.
# Milestone 1 renders one silent MP4. It does not mix audio or stitch chunks.

ARG FFMPEG_IMAGE=invook-ffmpeg:8.1.3
FROM ${FFMPEG_IMAGE} AS ffmpeg

FROM node:22-bookworm-slim AS build
WORKDIR /src
RUN corepack enable && corepack prepare pnpm@10.33.4 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages packages
COPY functions functions
COPY apps apps
COPY infra infra
COPY turbo.json ./
# The lockfile replaces unionfs with this directory. pnpm install fails without it.
COPY third_party/unionfs third_party/unionfs
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @invook/function-render... build

FROM node:22-bookworm-slim
LABEL org.opencontainers.image.licenses="Apache-2.0 AND GPL-2.0-or-later"

# A short acquire timeout keeps a stalled mirror from sitting on an idle connection.
RUN apt-get update \
    -o Acquire::Retries=5 \
    -o Acquire::http::Timeout=20 \
    -o Acquire::https::Timeout=20 \
  && apt-get install -y --no-install-recommends \
    ca-certificates curl unzip zlib1g \
    libnss3 libnspr4 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 \
    libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libgbm1 \
    libasound2 libpango-1.0-0 libcairo2 libxshmfence1 fonts-liberation \
  && rm -rf /var/lib/apt/lists/*

COPY --from=ffmpeg /usr/local/bin/ffmpeg /usr/local/bin/ffmpeg
COPY --from=ffmpeg /usr/local/bin/ffprobe /usr/local/bin/ffprobe
COPY --from=ffmpeg /usr/local/share/licenses/ffmpeg /usr/local/share/licenses/ffmpeg

# chrome-headless-shell, not system Chrome: Chrome 157 has no begin-frame capture.
ARG CHROME_URL=https://storage.googleapis.com/chrome-for-testing-public/158.0.8127.36/linux64/chrome-headless-shell-linux64.zip
ARG CHROME_SHA256=2d3a23017323c54fd457a678e4351f895c4076d8050e39d5aa6247f93448b73a
RUN curl -fsSL "$CHROME_URL" -o /tmp/chrome.zip \
  && echo "$CHROME_SHA256  /tmp/chrome.zip" | sha256sum -c - \
  && unzip -q /tmp/chrome.zip -d /opt/chrome \
  && rm /tmp/chrome.zip \
  && chmod +x /opt/chrome/chrome-headless-shell-linux64/chrome-headless-shell

ENV INVOOK_CHROME_PATH=/opt/chrome/chrome-headless-shell-linux64/chrome-headless-shell
ENV INVOOK_FFMPEG=/usr/local/bin/ffmpeg

WORKDIR /opt/invook
COPY --from=build /src /opt/invook
ENTRYPOINT ["node", "functions/render/dist/cli.js"]
