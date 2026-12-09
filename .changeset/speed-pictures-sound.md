---
"@invook/schema": minor
"@invook/editor": minor
"@invook/renderer": minor
"@invook/api": minor
"@invook/web": minor
---

Clips play at a speed from 0.5 to 3 with the voice's pitch kept, in the preview, the browser export (a WSOLA stretch) and the server's render (setpts and atempo). `edit_timeline` takes `set_speed`, and `set_clips` an optional speed per clip. Two layer kinds join: image items put an uploaded picture over a source span as a 50/50 with the speaker moved into the bottom half, full screen, or in a box; audio items lay uploaded music or a voiceover under the video, pinned to the finished video's time, at their own volume. The editor gets Speed for a selected clip, and Overlay and Audio in its toolbar. The timeline loses its plus button, the toolbar icons are smaller, and a grip on the timeline's top edge drags it taller or shorter within limits. Server renders leave pictures and added sound out, like the other layers.
