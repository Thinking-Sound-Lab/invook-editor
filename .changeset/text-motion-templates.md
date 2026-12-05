---
"@invook/schema": minor
"@invook/editor": minor
"@invook/web": minor
---

Text, motion and templates join captions and zooms as layers. Text comes in four presets, Headline, Label, Lower third and Typewriter, each with its own entrance and exit; it is added at the playhead, and its words, preset, height, size, start and end can change. Motion graphics are written as code that draws one frame on a canvas; they run in a sandboxed worker with no network, are stopped if they fail or hang, and show their settings as fields. Progress bar, Counter and Call to action come with the editor. Templates, Bold, Clean and Story, lay out captions, zooms, a hook or the speaker's name and a closing call to action in one tap, as ordinary items that stay editable. Agents get `apply_template`, and `add_item` takes text and motion. The editor page now sends a Content-Security-Policy in production.
