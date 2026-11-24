// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/** The same instructions back the MCP guide resource. The CLI skill copies this text in a later milestone. */
export const authoringGuide = `# Making a video with Invook

1. Call whoami to confirm the connection.
2. create_project. The default frame is 1920×1080 at 30 fps. Times you send are seconds; Invook stores whole frames.
3. Gather assets with create_upload or import_asset_from_url, then poll get_asset until status is ready. A graphics-only video can skip this.
4. write_scene with scene.html, optional scene.css and scene.js. Fix every lint error before continuing. A scene is a pure function of time: no network, no Math.random, no document queries outside the scene.
5. edit_timeline in one batch: add tracks (bottom to top), then clips. Clips on one track must not overlap. A scene clip references the scene id and can cover the whole duration.
6. render_frames at a few times and look at the images. If a frame is wrong, patch_scene or edit_timeline and look again.
7. get_preview_link and share it. start_render when the frames look right, then poll get_render.

Tracks are video, audio or overlay. Audio clips go on audio tracks. Image sequences are one asset and one clip.

A phone video is cut with ffmpeg, not by drawing frames. Upload an mp4 or mov, call trim to keep a range or drop_span to remove a range and join what remains, then export_cut. Times are seconds. The cut chat can transcribe words and times first, then call those same tools.
`;

export const makeVideoPrompt = `Plan the video, gather any assets, build the timeline, write scenes, check frames with render_frames, share the preview link, then start the render.`;
