# SPDX-FileCopyrightText: 2026 Invook contributors
# SPDX-License-Identifier: Apache-2.0

# Separate ffmpeg image. Invook starts ffmpeg and ffprobe as processes.
# It does not link libav and does not vendor a binary.
#
# Default build, once source pins exist:
#   --enable-gpl --enable-libx264 --enable-libvpx
# LGPL-only build: set INVOOK_FFMPEG_LGPL_ONLY=1 and omit --enable-gpl and --enable-libx264.
# --enable-nonfree is never used. AAC uses ffmpeg's built-in encoder.

FROM debian:bookworm-slim

ARG FFMPEG_URL
ARG FFMPEG_SHA256
ARG X264_URL
ARG X264_SHA256
ARG LIBVPX_URL
ARG LIBVPX_SHA256
ARG INVOOK_FFMPEG_LGPL_ONLY=0

RUN test -n "$FFMPEG_URL" && test -n "$FFMPEG_SHA256" || \
    (echo "ffmpeg source pins are unset. See third_party/ffmpeg/README.md" && exit 1)

# Compile steps are added with the pinned, checksummed tarballs.
# Until then this image fails closed rather than downloading an unpinned source.
