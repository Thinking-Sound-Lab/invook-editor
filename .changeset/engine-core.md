---
"@invook/function-render": minor
"@invook/renderer": minor
"@invook/runtime": minor
"@invook/scene-kit": minor
"@invook/scene-lint": minor
"@invook/timeline": minor
---

A graphics project of image, text, shape and scene clips renders locally to a silent MP4. The project document matches `@invook/schema`. Capture uses pinned chrome-headless-shell. Chromium's process keeps the parent environment except the AWS credential variables. Scene-lint warns, and names the file, when a blur stack or a shader loop will render slowly on CPU. `timeSampleFrames` times a few frames without encoding so a later `validate_project` can raise the same warning. Golden frames and seek order are checked in CI. Audio mixdown, video clips and chunked rendering stay in later milestones.
