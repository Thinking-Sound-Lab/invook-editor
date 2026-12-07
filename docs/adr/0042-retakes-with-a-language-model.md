<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0042: Cut retakes with a language model

- Status: superseded by [ADR 0049](0049-tight-first-pass-in-story-order.md), which reads every take in one call, cuts retakes across takes and puts the pieces in story order. The models and `INVOOK_EDIT_MODEL` stay.
- Date: 2026-12-01

## Context

A talking-head creator says a line, stumbles, and says it again. The rough cut in [ADR 0041](0041-talking-head-editor.md) removes silence, filler words and pauses, but it keeps both takes, so the creator still has to find and delete every earlier attempt by hand. Whether two stretches of speech are the same line said twice is a question about meaning, which word times and the sound level cannot answer.

## Decision

The rough cut asks a language model which words are retakes, and drops them the way it drops filler.

- **What the model reads.** The transcript of one video goes to the model. It has one line per phrase, with every word written as `index:word` and filler in braces. The model returns inclusive word ranges, each labelled as one of these:
  - `retake`: an earlier attempt at a line said again. The last complete, fluent delivery stays, unless an earlier one is clearly better.
  - `false_start`: a sentence begun and abandoned.
  - `stumble`: words fumbled and corrected at once.
  - `aside`: a note about the recording, such as "let me say that again".
- **What the model must leave.** The instructions tell it to keep anything said once, repetition on purpose, and lists or summaries that repeat a point. When unsure, it keeps the words.
- **Checks.** Ranges are clamped to the transcript and merged where they touch. If a reply would remove more than 60% of the spoken words, it is not used and the reply says so.
- **Cutting.** `planFirstDraft` takes the ranges and treats those words like filler. The cut closes over them with the same padding and air-gap rules, and `removedSpans` lists them as `retake: "…"`. `rough_cut` takes `retakes` (default true). `list_sources` says whether the server can find retakes.
- **Model.**
  - With `ANTHROPIC_API_KEY`, the model is Claude Sonnet 5.5. With `OPENAI_API_KEY` only, it is GPT-6.2 Sol. Both run at low effort, because the task is reading.
  - `INVOOK_EDIT_MODEL` names another model as `provider:model`, or turns retakes off with `off`.
  - Without a key, or without word times, there is no retake pass.
- **Storage.** The result is stored beside the upload's transcript (`retakes.json`) with the model's name and the word count. A second rough cut reuses it, and a different model or transcript reads the video again.
- **Editor.** The editor's words carry a `retake` mark, so a cut part made of a retake is labelled `Retake "…"` and can be put back like any other. The editor says when the server has no model.

## Consequences

- The transcript text of each upload goes to Anthropic or OpenAI, as the audio already goes to Deepgram or OpenAI for word times. Self-hosters choose by which keys they set.
- A video is read once per model, at a cost of a few cents for fifteen minutes of speech. The rough cut waits for the model, about ten seconds on a short take.
- The model can miss a retake or take one too many. Every removed span stays on the timeline to restore, and agents are told to read the cut back.
- The CLI's local mode has no retake pass. An agent there reads the transcript itself.
