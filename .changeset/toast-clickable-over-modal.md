---
'@accounter/client': patch
---

A toast shown over an open dialog, side panel or drawer can be clicked: dismissed, or its action
used. It was drawn on top but took no clicks, because an open modal turns pointer events off for
everything outside it. Pressing a toast also no longer counts as a press outside the modal, so the
form under it stays open.
