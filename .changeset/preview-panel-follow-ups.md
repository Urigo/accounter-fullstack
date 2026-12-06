---
'@accounter/client': patch
---

The document preview is a wide panel on the right instead of a narrow drawer. The scan fits the
panel's width, the panel is resized by dragging its left edge (the width is remembered), and the scan
is zoomed with the buttons or Ctrl/⌘ + wheel and panned by dragging it. The page behind it stays
usable, so a document can be edited while its scan is open.

Applying a suggested description or tags no longer opens a full-screen "similar charges" dialog
that had to be answered on the spot. The similar charges are checked in the background and offered
as a follow-up: a toast with a Review button, and an entry in the Follow-ups inbox (the bell in the
header) that stays until it is applied or dismissed. Closing a review keeps the follow-up. The inbox
also lists the latest error and warning messages, so a toast that disappeared can still be read.
