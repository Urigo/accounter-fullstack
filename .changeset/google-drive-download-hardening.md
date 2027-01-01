---
'@accounter/server': patch
---

Harden Google Drive file downloads and shared-folder listing: reject non-2xx responses, unexpected
content types (such as sign-in HTML pages), and bodies over the 25MB limit; page through every
folder result while excluding trashed files and encoding the folder id; surface HTTP errors with a
clear message; and fail fast when `GOOGLE_DRIVE_API_KEY` is missing.
