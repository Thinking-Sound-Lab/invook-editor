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

Pinned sources, with sha256 values recorded from the downloaded archives:

| Piece  | Pin                                        | Archive sha256                                                     |
| ------ | ------------------------------------------ | ------------------------------------------------------------------ |
| ffmpeg | 8.1.3                                      | `7138d28c96d9d3e3af4ee3d8cad72741f8ffb40da90c1112235dea3ecd3178a3` |
| libvpx | 1.17.0                                     | `1020f184046187baa2985dbde38e0691f49c44088bca7a1842b0236c6081dc0a` |
| x264   | `b35605ace3ddf7c1a5d67a2eb553f034aef41d55` | `cd71a7515b0e9a012e1ac9b1f8415bebcaf6fc97d4db32286642ac4c0fbe24f9` |

`pins.json` is the source of truth. `build.sh --verify-only` downloads any missing archive and checks those hashes. `build.sh` then builds `invook-ffmpeg:8.1.3`. The image was not built in the environment that recorded the hashes, because Docker was not available there. Do not replace a hash without downloading the archive again.
