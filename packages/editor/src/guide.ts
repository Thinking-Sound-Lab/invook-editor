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
A good rough cut sounds like the speaker on their best day: every sentence they meant to say, nothing they didn't, in the order that makes the most sense.
- Remove dead air at the start and end, every pause, and filler (um, uh, you know, I mean, a filler "like"). The first pass is tight: each phrase starts as the last one ends.
- Remove false starts, stumbles and repeated takes, in one recording or across several. When a line is said twice, keep the last clean delivery unless an earlier one is clearly better, and say which you kept.
- Understand what the speaker is telling the viewer, and keep the recorded order unless there is a clear reason to move something: takes recorded out of order, a hook said late, a point that relies on one explained after it, or a call to action said before the end.
- Never cut inside a word. Cut in the silence between words, about 0.02s before a word and 0.04s after one (the sound crossfades 25 ms either side of every join); get_transcript with detail=words gives exact times.
- After the rough cut, do not remove or reorder anything the user did not ask about.

Choose pacing=balanced for ordinary speech, natural to preserve more air, or tight for a brisk edit. rough_cut does this for one source or, without sourceId, for every source at once. When the server has a language model (list_sources says so) it reads every transcript together: it drops retakes across takes and puts the pieces in story order, and its reply says what the video is about and what it moved. Otherwise read the transcripts for lines said twice and for the order, and fix them with edit_timeline. Then read the cut back with get_timeline and check every join before rendering.

## Several sources
Sources play in the order they were added until rough_cut or set_clips orders them. Use edit_timeline with set_clips to reorder or interleave them.

## Layers: captions, zooms, text and motion
Layer tracks sit over the cut in layer order, and get_timeline lists every track and item by id. Items are pinned to source time, so they follow their words through later cuts.
- add_captions captions the cut word by word from the transcript (presets pop, clean, highlight). Fix a misheard word with edit_timeline set_caption_text.
- auto_zoom punches in from one clip to the next. edit_timeline add_item with kind=zoom adds one over a source span.
- edit_timeline add_item with kind=text puts a headline, label, lower third or typewriter text over a source span. Take the span from get_transcript so the text appears with the words it belongs to.
- edit_timeline add_item with kind=motion adds motion graphics you write as code: a script with function draw(ctx, frame) that draws one frame on a canvas from frame.t, frame.progress, frame.width, frame.height and frame.params. Declare the settings a person may change (text, numbers, colours) in params; the editor shows a field for each.
- apply_template lays out a whole look at once (bold, clean or story): captions, zooms, a hook headline or your name, and a closing call to action. It replaces the layers there were; everything it makes can be changed afterwards.
- update_item and remove_items change any item by id; move_track changes which layer is on top.
Server renders do not draw layers yet. When the cut has layers, tell the user to export from the editor to get them.

## Delivering
When the edit is done, call render once and give the user the link it returns. Say what you changed, the new length, and anything you chose between. Only describe edits the tools made. Music, sound effects, speed changes, colour and cut-outs are not available yet; say so plainly if asked.`;
