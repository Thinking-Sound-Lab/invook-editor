<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ffmpeg

Invook stays Apache-2.0 by treating ffmpeg as a separate program.

- `FfmpegRunner` is the only place that starts `ffmpeg` or `ffprobe`. There are no libav bindings and no WebAssembly ffmpeg in Invook's code.
- This directory holds the Dockerfile and build script. It holds no binary. Packages that bundle ffmpeg, such as `ffmpeg-static`, are not dependencies.
- The default image is GPL because of libx264. Flags are `--enable-gpl --enable-libx264 --enable-libvpx`. `--enable-nonfree` is never used.
- An `INVOOK_FFMPEG_LGPL_ONLY=1` build omits x264 for VP9 and Opus output.
- Render and ingest images copy the binaries and the GPL text from this image. Those images are labelled `Apache-2.0 AND GPL-2.0-or-later`.
- A release publishes the exact ffmpeg and x264 source tarballs and this build script.

Source URLs and checksums are chosen when the engine milestone pins them. `build.sh` refuses to run until then. Do not invent a checksum.
