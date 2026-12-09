---
"@invook/ai-models": minor
"@invook/api": minor
"@invook/core": minor
"@invook/editor": minor
"@invook/web": minor
---

The first rough cut is tight and in story order. Every pause over 0.12 s comes out, leaving 0.02 s before a word and 0.04 s after it, so each phrase starts as the last one ends; without word times, pauses of 0.25 s or more come out. The sound now crossfades over 50 ms at every join, centred on the cut, in the server render, the browser export and the preview, instead of fading to silence for 12 ms on each side, so no gap can be heard between pieces. Server render parts are picture only now, with the sound mixed for the whole video in one go. A language model now reads every take together instead of one video at a time. It works out what the video says, cuts retakes across takes (keeping the best delivery), false starts and stumbles, and puts the pieces in the order that makes the most sense, keeping the recorded order unless there is a clear reason. `rough_cut` takes `reorder` beside `retakes` and its reply says what the video is about and what moved. The project keeps the story so the same takes are read once. The web editor keeps pieces in the order they play, shows each stretch of a take with its number, moves a stretch with Earlier and Later, and shows the model's summary after a rough cut. The editor state's `findsRetakes` is now `readsStory`.
