<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0043: Export on the device's GPU, and render faster on the server

- Status: accepted
- Date: 2026-12-01

## Context

Exports were slow. A creator's iPhone takes are 4K HEVC. The server decoded every frame of every take, including the parts the cut removes, and encoded the result at 4K on the CPU. In the Docker VM on an M1 Mac, decoding 4K HEVC in software runs at 30 to 40 fps and encoding 4K H.264 at about 9 fps, so a two-take project took several minutes.

The probe also read a phone's portrait video as landscape. Phones store portrait video as landscape pixels with a rotation, so the export was a 4K landscape frame with the video small in the middle.

## Decision

**The editor exports on the device.**

- The browser's WebCodecs decoder and encoder do the video work, using the hardware where there is some, such as VideoToolbox on a Mac.
- A WebGL2 pass turns each frame upright, scales it to the export size and adds black bars where needed. It uses mipmaps, so 4K scales down cleanly to 1080p.
- [Mediabunny](https://mediabunny.dev) (MPL-2.0) reads the uploads by byte range, so only the parts the cut uses are fetched. It also writes the mp4.
- The export follows the server's plan: the first clip's frame rate, clip edges on the frame grid, each clip's sound exactly as long as its picture, and a 12 ms fade at every join. [ADR 0049](0049-tight-first-pass-in-story-order.md) replaced that fade with a 50 ms crossfade centred on the cut.
- Sound is AAC where the browser can encode it, otherwise Opus.
- The file stays in the browser for the person to download; nothing is uploaded.
- If the browser has no WebCodecs, cannot decode a take, or cannot encode H.264 at that size, the editor falls back to the server and says why.

**Exports are 1080p by default.** The size caps the short side of the picture: 720p, 1080p, or the original. The editor's top bar offers these, and the `render` tool takes `size`.

**The server renders in parts.**

- A part is a run of clips from one take, at most 8 seconds long, split wherever the cut skips 2 seconds or more.
- Each part seeks straight to its first clip, so long cuts are never decoded. It is encoded once and kept in a per-project cache, keyed by the source file and the exact frames.
- The parts are joined without encoding the picture again, and the sound is encoded once.
- Exporting the same cut again only joins, and a trim re-renders one part.

**Fixes.**

- The probe reports a rotated video's upright size, so the editor's preview, the thumbnails and the exports all have the right shape.
- Timeline thumbnails come from keyframes only, with each keyframe's own time.

## Consequences

- Export speed depends on the person's device. Measured in this setup:

  | Case                                            | Time   |
  | ----------------------------------------------- | ------ |
  | Server, two 4K takes cut to 114 s, first export | 359 s  |
  | Server, same cut exported again                 | 4.7 s  |
  | Browser, 12 s test video, software only         | 22.5 s |

  A Mac with hardware video should be much faster, but that has not been measured.

- A device export reads the original uploads, about 40 Mbit/s for 4K phone video. That is fast on a local server and costly over a slow link.
- The finished file is held in memory until it is downloaded. Very long exports use a lot of memory.
- Agents and browsers without WebCodecs still use the server.
- The server's part cache lives on its disk. A restart, or an hour without use, clears it.
