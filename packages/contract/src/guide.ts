// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/** The same instructions back the MCP guide resource. */
export const authoringGuide = `# Cutting a phone video with Invook

1. Call whoami to confirm the connection.
2. create_project, or reuse the Cuts project.
3. create_upload an mp4 or mov, PUT the file to uploadUrl, then complete_upload.
4. trim keeps a range. drop_span removes a range and joins the parts that remain. Times are seconds.
5. export_cut copies the result into the library and returns the path that plays it.

There is no timeline. The edit uses ffmpeg on the CPU. A transcript, when one is available, gives word times the same tools can use.
`;

export const makeVideoPrompt = `Upload one phone video. Keep a range with trim, or remove a range and join the kept parts with drop_span, then export_cut. Times are seconds. Do not describe a timeline.`;
