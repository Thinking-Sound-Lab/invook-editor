---
"@invook/api": minor
"@invook/editor": minor
"@invook/renderer": minor
"@invook/web": minor
---

Exports are much faster. The editor exports on the device: WebCodecs decodes and encodes with the hardware where there is some, and a WebGL2 pass turns, scales and letterboxes each frame on the GPU. Browsers that cannot do that fall back to the server, which now renders in parts. Each part seeks straight to its clips instead of decoding the whole take, is kept for the next export, and is joined without encoding the picture again. Exports are 1080p by default, with 720p and the original size in the editor's top bar and as the `render` tool's `size`. A phone's portrait video is now read upright, so it exports as a portrait video instead of a small picture inside a landscape frame. Timeline thumbnails come from keyframes only.
