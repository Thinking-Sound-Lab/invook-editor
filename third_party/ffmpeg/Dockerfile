# SPDX-FileCopyrightText: 2026 Invook contributors
# SPDX-License-Identifier: Apache-2.0

# Separate ffmpeg image. Invook starts ffmpeg and ffprobe as processes.
# It does not link libav and does not vendor a binary.
#
#   third_party/ffmpeg/build.sh
#   INVOOK_FFMPEG_LGPL_ONLY=1 third_party/ffmpeg/build.sh
#
# The default image is GPL because of libx264. --enable-nonfree is never used.
# AAC uses ffmpeg's built-in encoder.

FROM debian:bookworm-slim

ARG FFMPEG_URL
ARG FFMPEG_SHA256
ARG X264_URL
ARG X264_SHA256
ARG LIBVPX_URL
ARG LIBVPX_SHA256
ARG INVOOK_FFMPEG_LGPL_ONLY=0
ARG LICENSE_LABEL=GPL-2.0-or-later

RUN test -n "$FFMPEG_URL" && test -n "$FFMPEG_SHA256" \
  && test -n "$LIBVPX_URL" && test -n "$LIBVPX_SHA256" \
  || (echo "ffmpeg source pins are unset. See third_party/ffmpeg/README.md" && exit 1)

LABEL org.opencontainers.image.licenses="${LICENSE_LABEL}"

# zlib is what turns on the built-in PNG decoder. Frame input is image2pipe PNG.
# A short acquire timeout keeps a stalled mirror from sitting on an idle connection.
RUN apt-get update \
    -o Acquire::Retries=5 \
    -o Acquire::http::Timeout=20 \
    -o Acquire::https::Timeout=20 \
  && apt-get install -y --no-install-recommends \
    build-essential ca-certificates curl nasm pkg-config tar xz-utils zlib1g-dev \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /src

RUN curl -fsSL -A invook-ffmpeg-build "$LIBVPX_URL" -o libvpx.tar.gz \
  && echo "$LIBVPX_SHA256  libvpx.tar.gz" | sha256sum -c - \
  && mkdir libvpx && tar -xzf libvpx.tar.gz -C libvpx --strip-components=1 \
  && cd libvpx \
  && ./configure --prefix=/usr/local --enable-static --disable-shared --enable-pic \
       --disable-examples --disable-tools --disable-unit-tests --disable-docs \
  && make -j"$(nproc)" && make install

RUN if [ "$INVOOK_FFMPEG_LGPL_ONLY" != "1" ]; then \
      test -n "$X264_URL" && test -n "$X264_SHA256" \
      && curl -fsSL -A invook-ffmpeg-build "$X264_URL" -o x264.tar.gz \
      && echo "$X264_SHA256  x264.tar.gz" | sha256sum -c - \
      && mkdir x264 && tar -xzf x264.tar.gz -C x264 --strip-components=1 \
      && cd x264 \
      && ./configure --prefix=/usr/local --enable-static --enable-pic --disable-cli \
      && make -j"$(nproc)" && make install \
      && mkdir -p /usr/local/share/licenses/ffmpeg \
      && cp COPYING /usr/local/share/licenses/ffmpeg/x264-COPYING; \
    fi

RUN curl -fsSL -A invook-ffmpeg-build "$FFMPEG_URL" -o ffmpeg.tar.xz \
  && echo "$FFMPEG_SHA256  ffmpeg.tar.xz" | sha256sum -c - \
  && mkdir ffmpeg && tar -xJf ffmpeg.tar.xz -C ffmpeg --strip-components=1 \
  && cd ffmpeg \
  && extra="" \
  && if [ "$INVOOK_FFMPEG_LGPL_ONLY" != "1" ]; then extra="--enable-gpl --enable-libx264"; fi \
  && ./configure \
       --prefix=/usr/local \
       --pkg-config-flags=--static \
       --extra-cflags="-I/usr/local/include" \
       --extra-ldflags="-L/usr/local/lib" \
       --extra-libs="-lpthread -lm" \
       --disable-shared --enable-static \
       --disable-debug --disable-doc --disable-ffplay \
       --enable-libvpx $extra \
  && grep -q '#define CONFIG_PNG_DECODER 1' config_components.h \
  && if [ "$INVOOK_FFMPEG_LGPL_ONLY" != "1" ]; then \
       grep -q '#define CONFIG_LIBX264_ENCODER 1' config_components.h; \
     fi \
  && make -j"$(nproc)" && make install \
  && mkdir -p /usr/local/share/licenses/ffmpeg \
  && cp COPYING.GPLv2 COPYING.LGPLv2.1 LICENSE.md /usr/local/share/licenses/ffmpeg/ \
  && cd / && rm -rf /src

WORKDIR /
CMD ["ffmpeg", "-version"]
