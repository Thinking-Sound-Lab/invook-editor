<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0035: Draft a cut from the spoken words

- Status: accepted. The empty-send draft is replaced by [ADR 0038](0038-agent-chat.md), whose `rough_cut` tool uses the same filler rules. The 1 GB and 15 minute limits still apply.
- Date: 2026-11-25

## Context

[ADR 0033](0033-cut-chat.md) made Cut a chat over one phone video. The first version of that chat waited for a typed range such as `cut 0:12 to 0:18`. Uploading a video and sending it with no instruction did nothing. The cut should follow what was said, not a timeline the person has to mark.

## Decision

An empty message is a first draft. The server transcribes the video into word times, then keeps the spoken spans in one ffmpeg pass and exports that file. It does not re-encode once per gap. Filler words are um, uh, and the same class, including you know, i mean, sort of, and kind of, when those words sit close together. The word like is filler when a pause on an existing side sets it apart. A tight “like this” or “I like” keeps like. Words outside that list, including a non-Latin transcript, stay. `export_cut` follows.

A typed time range stays an extra instruction and still uses `trim` or `drop_span`. A message that is not empty and has no times is still refused.

Transcription is configured with `INVOOK_TRANSCRIBE_BIN` or `INVOOK_TRANSCRIBE_API_KEY`. A binary is used before the API. When both are unset, nothing is invented and the network is not called. An empty send then says that transcription is not configured. `INVOOK_MODEL_API_KEY` is not reused as a transcription key. The edit model, when set, still plans a non-empty instruction. It does not replace the empty-send draft.

A phone video over 1 GB or longer than 15 minutes is refused on upload and on every cut, including trim, drop, and export. The message names the limit it hit, and names both when both are crossed. A file of exactly 1 GB or exactly 15 minutes is inside the limit. The stored size is known before the bytes are read. An S3 upload URL is signed for the declared content length. When the transcription API is used, a wav over the 25 MB request limit is refused and the reply names that limit. A configured transcription program is not subject to that cap.

Home, Cut, and Profile stay the navigation. The draft is a chat result, not a timeline.

## Consequences

The Cut page sends an empty instruction after an upload. The result is a shorter file when the transcript contains silence, filler, or air. Word times come from the configured transcriber. The same ffmpeg trim, drop, and join tools apply the draft.
