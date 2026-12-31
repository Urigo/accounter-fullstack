---
'@accounter/client': patch
---

Escape closes the document preview panel while focus is inside it, or while nothing outside it has
been clicked since it opened. Clicking elsewhere hands Escape back to the page; clicking inside the
panel takes it again. When the preview was opened from a dialog or drawer, the first Escape closes
only the preview.
