// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/** The same instructions back the MCP guide resource. */
export const authoringGuide = `# Cutting a phone video with Invook

1. Call whoami to confirm the connection.
2. create_project, or reuse the Cuts project.
3. create_upload an mp4 or mov, PUT the file to uploadUrl, then complete_upload.
4. trim keeps a range. drop_span removes a range and joins the parts that remain. Times are seconds.
5. export_cut copies the result into the library and returns the path that plays it.

There is no timeline. The edit uses ffmpeg on the CPU. In the Cut chat, an empty message transcribes the video and drafts a cut that drops silence, filler words, and air gaps. A typed range such as cut 0:12 to 0:18 is an extra instruction and still uses trim or drop_span. A file over 1 GB or longer than 15 minutes is refused, and the reply names the limit.
`;

export const makeVideoPrompt = `Upload one phone video. An empty Cut chat message drafts a shorter cut from word times: drop silence, filler words, and air gaps, then export_cut. A typed range still uses trim or drop_span. Times are seconds. Refuse a file over 1 GB or longer than 15 minutes and name the limit. Do not describe a timeline.`;
