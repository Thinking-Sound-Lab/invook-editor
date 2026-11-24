<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0034: Transcribe words before a chat cut

- Status: accepted
- Date: 2026-11-24

## Context

[ADR 0033](0033-cut-chat.md) cuts a phone video from a chat instruction. A typed range such as `cut 0:12 to 0:18` is enough for the local stand-in. It cannot find “the part where I say we will circle back”, because that span lives in the words, not in the message.

The design document’s `TranscriptionProvider` is an asynchronous Amazon Transcribe job. The chat needs a word list in the same request, then the same `trim`, `drop_span`, and `export_cut` tools. That job port stays unimplemented.

## Decision

The cut chat has two model steps.

1. Transcription returns words with start and end times in seconds. `INVOOK_TRANSCRIBE_BIN` runs a local program. ffmpeg, through `FfmpegRunner`, extracts a 16 kHz mono wav, and the program prints JSON on stdout. `INVOOK_TRANSCRIBE_ARGS` may replace `{input}` with that wav path. Otherwise `INVOOK_TRANSCRIBE_API_KEY` calls an OpenAI-compatible `audio/transcriptions` endpoint (`INVOOK_TRANSCRIBE_BASE_URL`, `INVOOK_TRANSCRIBE_MODEL`). A configured binary is used before the API. The key is read from the environment and is not written into the repo, a log, or an error.
2. The edit step decides the cuts. When `INVOOK_MODEL_API_KEY` is set and a transcript is present, that model receives the instruction and the word times and calls `trim`, `drop_span`, and `export_cut`. When the key is unset, or when it is set and there is no transcript, the edit model is not called. The local stand-in plans the cut. `cut 0:12 to 0:18` still keeps that span. A spoken instruction without a transcript asks for a time range. `cut the part where I say …` removes the matching words. `keep` or `cut where I say …` keeps them. Words inside that phrase, including "and" and numbers such as "4.1", are not a typed range.

If neither a transcription binary nor `INVOOK_TRANSCRIBE_API_KEY` is set, the chat does not call a transcription program or the network. A typed range still works. Tests pass a fixture transcript with word times.

The public tools stay `trim`, `drop_span`, and `export_cut`. The edit key is not reused as a transcription key.

## Consequences

A missing transcription key leaves spoken cuts unavailable until a transcript is supplied in-process, and it does not contact a model. The same is true when the edit key is set and there is no transcript: the edit model is not called. Amazon Transcribe remains a later adapter. Scene, preview, and timeline behaviour is unchanged.
