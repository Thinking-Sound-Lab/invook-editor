---
"@invook/core": minor
"@invook/editor": minor
---

The rough cut checks the sound as well as the word times. Pauses of 0.2 s or more under a tenth of the recording's speech level are cut out of the kept speech, so a word the speech service timed over a pause no longer keeps the pause, and a piece that is only silence goes. A retake cut is widened over kept words just before it that repeat the words just after it, so a restarted line no longer plays its opening words twice. A dropped word timed over a kept one no longer takes the kept word with it.
