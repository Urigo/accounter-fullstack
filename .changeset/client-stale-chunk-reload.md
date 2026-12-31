---
'@accounter/client': patch
---

A tab opened before a client deploy no longer stops at "Unexpected Error" when it opens a screen
for the first time. The new build renames its chunks, so the old names fail to load; the client now
recognizes that failure and reloads the page once to pick up the new build, and shows "New Version
Available" with a reload button if it still fails.
