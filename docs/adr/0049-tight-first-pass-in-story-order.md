<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0049: A tight first pass, in story order

- Status: accepted
- Date: 2026-12-07

## Context

The rough cut in [ADR 0041](0041-talking-head-editor.md) keeps 0.06 s of sound on each side of a word and keeps pauses up to 0.4 s inside a span, so a join can carry half a second of air. [ADR 0042](0042-retakes-with-a-language-model.md) has a language model look for retakes one video at a time. A line said in take 1 and again in take 2 therefore stays twice, and the cut always plays in the order the takes were uploaded and the words were said. That holds even when the takes were recorded out of order or the hook was said last.

Creators want a first pass that is tight, where each phrase starts as soon as the last one ends. They also want the model to understand what the video is saying and place the pieces so it makes sense.

## Decision

The rough cut is tight, and a language model reads every take together, as an editor would.

- **Tight joins.** With word times, 0.02 s stays before a word and 0.04 s after it, because endings trail off and word times tend to end early. Any pause over 0.12 s is cut down to that padding, which leaves 0.06 s of air at a join.
  - The sound checks the word times (2026-12-09). A speech service can time a word over a pause, two seconds for one "with", so word times alone left pauses in. Stretches of at least 0.2 s where the sound stays under a tenth of the recording's speech level (its 90th percentile, about -20 dB, so a quiet recording is measured against itself) are cut out of the kept speech too, leaving 0.08 s after the speech and 0.04 s before it. A piece that is only silence goes. Measured on a 92 s phone take, this took the silence left inside kept speech from 6.4 s to 1.6 s and dropped no speech but a repeated word.
  - A dropped word is kept clear of the kept words beside it, so a dropped word timed over a kept one no longer takes it along.
  - Without word times, drops in the sound of 0.25 s or more (at -35 dB) come out, with 0.03 s left on each side.
- **Crossfaded joins.** The sound of two pieces overlaps by 50 ms at every join, centred on the cut, on equal-power (quarter-sine) curves. The piece before plays on 25 ms past its out point while fading out, and the piece after starts 25 ms before its in point while fading in. The picture still cuts on the frame, so the length and the sync do not change. This replaces the 12 ms fade to silence at each join from [ADR 0043](0043-export-on-the-device.md), which left a dip you could hear. Only the very start and end of the video still fade over 12 ms.
  - The server renders each part's picture as before but mixes the sound for the whole video separately. One ffmpeg run handles up to 120 pieces, joined with `acrossfade`, and the chunks are then crossfaded the same way, which keeps each filter graph far under the 128 KB limit on one argument.
  - The browser's export overlap-adds each piece's sound with the same curves (`SoundMixer` in `apps/web/lib/export-plan.ts`).
  - Longer joins over quiet sound (2026-12-09). 50 ms sounded like a hard cut: the room's sound and breath jumped at every join. In the browser's export and the preview, the kept speech on both sides now plays at full volume, and the overlap runs over the quiet sound beside the cut instead (`joinSides`). The piece before plays on past its out point, fading out, as far as the sound after the cut stays quiet. The piece after fades in over the quiet sound before its in point. Each side runs from 25 ms up to 100 ms and never longer than the piece beside it, and "quiet" is the same tenth of the recording's speech level the rough cut uses, so no cut word creeps back in. The server's render keeps the 50 ms crossfade for now.
  - The preview starts the next piece 0.3 s early on its second video element, muted and hidden, playing it up to twice as fast while muted if the browser was slow to start it. It stays muted until its crossfade begins, because iOS ignores a video's volume. The picture changes only at the end of the current piece; a piece that started too late jumps to its in point rather than show what was cut, and one the browser refuses to start falls back to switching at the end. A piece at the very start of its file has nothing before it to play early, so it starts 60 ms before the join, about how long a browser takes to start a video. The two elements then crossfade across the cut by their volumes. A piece too short to start early switches at its end, as before.
- **One read of every take.** One model call gets the transcripts of every source being cut, in timeline order. Each transcript has a line per phrase and every word written as `index:word`. This replaces the per-video call of ADR 0042. The model returns:
  - `summary`: what the video tells the viewer;
  - `cuts`: inclusive word ranges in one recording, labelled `retake`, `false_start`, `stumble` or `aside`. A retake can be an earlier attempt in the same take or a weaker delivery in another take;
  - `order`: the lines to play, each named by its recording and its first word, in the order they should play;
  - `changes`: one sentence on what moved and why.
- **What the model is told.** It first works out the point of the video, then cuts what the speaker would not keep. Anything said once stays, as do repetition on purpose and lists or summaries that repeat a point. It keeps the recorded order unless there is a clear reason to move something: takes recorded out of order, a hook or promise said late, a point that relies on one explained after it, or a call to action said before the end. It moves whole lines and keeps a sentence's lines together. When unsure, it keeps the words and the order.
- **Checks.** Cuts are clamped to their recording and merged where they touch. A cut is widened over up to four kept words just before it that repeat the words just after it: a restarted line says its opening words again ("this report where, where you can rent…"), and a cut that ends a word early leaves both in. The later words stay. Order entries that point at no word are dropped. An edit that would keep less than 40% of the longest take's spoken words is not used, and the reply says so. With one take this is the old rule of not removing more than 60%. Several takes of one script lose most of their words, but never more than one take's worth. A retake repeats words that are still said in what is kept, so an edit is also not used when it removes more than 15% of the spoken words (or 12 words, whichever is more) that are said nowhere in what is kept.
- **Planning** (`planStoryCut` in `@invook/core`).
  - Each source is cut tight from its words, as `planFirstDraft` cuts it. The cut is then split only where the order jumps. Pieces that still follow each other in the recording play as one stretch, keeping their natural flow.
  - Where a split falls between two words closer than the padding, it falls between them in proportion to the padding, so no sound plays twice.
  - Speech the order leaves out stays with the piece before it, or just before the source's first listed piece. A source the order never names plays where it was recorded, before the first piece of any source recorded after it.
  - Without an order, or when the model fails, the recorded order holds.
- **Model.** The same models and `INVOOK_EDIT_MODEL` as ADR 0042. Effort is now medium instead of low, because following an argument across takes is more than spotting a repeated line. The call allows 32,000 output tokens and three minutes.
- **`rough_cut`.**
  - It takes `reorder` (default true) beside `retakes`. Turning both off skips the model.
  - Its reply adds `What it says:` and `Order:` lines. When pieces play out of recorded order, a separate line says so.
  - Without `sourceId` it cuts every source, including any the cut left out, so a take dropped as a retake is read again. The model reads the takes in the order they were added; without the model's order, they keep the order they play in.
  - It saves the whole result as one `set_clips` revision. The story's clips take the place of the first clip of the sources it read. A source without words is cut from its sound level and keeps its place. A take the model dropped as a whole comes off the timeline.
  - When the model fails, the reply says why, and the cut keeps every take in recorded order.
- **Storage.**
  - The project keeps its last six stories in `assets/<projectId>/story.json`. Each is keyed by the model and by the list of sources read, with their uploads and word counts, so the same takes are read once.
  - The editor marks retakes from the most recent story that read a source. A per-upload `retakes.json` from ADR 0042 is still read for labels.
- **Web editor.**
  - The cut is an ordered list of pieces, so the model's order survives editing. No sound plays twice, and pieces that play one after the other and continue each other join.
  - The strip shows stretches: runs of one take that play in a row. Each starts with its take's number when there is more than one take. A removed part sits after the piece that ends where it starts, so a cut in recorded order looks as before.
  - Trimming stops at the video's neighbouring spans. Restore puts a part back after the piece before it.
  - Earlier and Later move the selected piece's stretch one place. In recorded order a stretch is a whole take, so they behave as Take earlier and Take later did.
  - After a rough cut, a notice shows the summary and what moved.
- **API.** The editor state's `findsRetakes` becomes `readsStory`.

## Consequences

- This replaces ADR 0042's per-video read, its low effort and its per-upload storage. It also drops ADR 0041's rule that the web editor puts each video's pieces back in source order.
- Tight cuts make many more joins. A word time that ends early clips a consonant more readily, though the crossfade's extra 25 ms softens it; the creator drags that edge.
- Cached server render parts made before this change hold sound; they are not reused, and parts are now picture only.
- The preview's crossfade follows the page's animation frames, so its curve moves in steps of about 16 ms, and iOS ignores a video's volume, so there the two sides simply overlap. The exports are exact.
- All of a project's transcripts go to the model in one request, at medium effort. That costs more and takes longer than ADR 0042's per-video read at low effort. The limit of 15 minutes per video bounds the request.
- A take added later is cut on its own and placed at the end, as before. Rough cut, run again, reads every take on the timeline together and replaces the trims.
- The model can move something that should stay, or miss a retake. Every removed span can be restored, Earlier and Later move stretches, undo covers the rough cut, and agents can call `rough_cut` with `reorder=false`.
- Moving a single sentence inside a stretch has no button yet. Agents do it with `set_clips`.
- The CLI's local mode still has no model pass.
