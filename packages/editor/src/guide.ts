// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * How an outside agent (Claude, ChatGPT, or any MCP client) edits with these
 * tools. MCP servers send it as their instructions and as a guide resource.
 */
export const EDITING_GUIDE = `Invook edits video. The user's videos live in a project; you change a timeline over them with these tools, and Invook renders the result.

## Getting started
1. Find or make a project: list_projects, or create_project.
2. Add the user's video to it. The tools say how in this place: a file path on this machine, or an upload link for the user to open.
3. Call list_sources with the projectId. Every editing tool takes that projectId.

## How the edit is stored
The cut is a timeline: an ordered list of clips, each a span of one source video. Editing it never changes the uploads, so a removed span can always be put back. There are two clocks:
- Source time: seconds into one source video. Transcripts, silences, shots and contact sheets use source time.
- Output time: seconds into the current cut, what the user sees when they play it.
When the user says "at 0:42" about the edited video, read it as output time.

## Understanding the footage
Use the cheapest tool that answers the question:
- Speech: get_transcript gives word times when a speech service is configured; list_sources says whether it is.
- Sound: find_silences finds pauses from the sound level alone.
- Picture: find_scenes finds shot changes; contact_sheet shows a stretch in one image; look shows exact frames.

## Making a rough cut
A good rough cut sounds like the speaker on their best day: every sentence they meant to say, nothing they didn't.
- Remove dead air at the start and end, pauses that drag, and filler (um, uh, you know, I mean, a filler "like").
- Remove false starts, stumbles and repeated takes. When a line is said twice, keep the last clean delivery unless an earlier one is clearly better, and say which you kept.
- Keep pauses and asides that carry meaning or personality.
- Never cut inside a word. Cut in the silence between words, about 0.06s clear of speech; get_transcript with detail=words gives exact times.
- Do not remove or reorder anything the user did not ask about.

rough_cut does the mechanical part, for one source or, without sourceId, for every source at once. When the server has a language model (list_sources says so) it also drops retakes and false starts, keeping the last clean take. Otherwise read the transcript for lines said twice and remove them with edit_timeline. Then read the cut back with get_timeline and check every join before rendering.

## Several sources
Sources play in the order they were added. Use edit_timeline with set_clips to reorder or interleave them.

## Delivering
When the edit is done, call render once and give the user the link it returns. Say what you changed, the new length, and anything you chose between. Only describe edits the tools made. Subtitles, music, speed changes, colour and cut-outs are not available yet; say so plainly if asked.`;
