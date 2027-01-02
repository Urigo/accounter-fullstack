---
'@accounter/server': minor
---

The server can move the files that are at Cloudinary into its own storage
(`MOVE_FILES_FROM_CLOUDINARY`), for some businesses or for all. It compares each file with
Cloudinary's own list, reads it back from the storage, and has its preview drawn on the way. Files
open at the same address all along, and nothing is deleted at Cloudinary.
