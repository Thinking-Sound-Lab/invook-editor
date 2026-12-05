---
"@invook/schema": minor
"@invook/editor": minor
"@invook/api": minor
"@invook/web": minor
---

Captions and zooms are layers on the timeline. Captions come word by word from the transcript in three styles, Pop, Clean and Highlight, at the top, middle or bottom of the picture, and a tap on one fixes its words or hides it. Auto zoom punches in from one clip to the next, and any piece can get its own zoom, stronger or softer, punched or pushed. Layers are pinned to source time, so they follow their words through every trim and restore, and undo covers them. The preview and the export draw them with the same code; the server's render leaves them out for now, and the editor says so before using it. Layers are items on generic layer tracks in layer order, and caption looks are presets kept as data. Agents get `add_captions` and `auto_zoom`, and `edit_timeline` takes `add_item`, `update_item`, `remove_items`, `set_track`, `remove_track`, `move_track` and `set_caption_text`; `get_timeline` lists every track and item by id.
