---
'@accounter/client': minor
---

- **Classification screen.** A new screen, `/classification` (in the sidebar under Businesses),
  sorts businesses and tax categories into the IRS code tree (the SHAAM 6111 lines) or into the
  books' sort code tree. Drag entities, one or a selection, from the list of unclassified entities
  onto a code, or from one code to another; each drop saves to the entities straight away, with
  Undo.
- The IRS tree shows inherited codes (from the sort code's default) apart from an entity's own, and
  collects entities whose code is not a valid 6111 line, so they can be fixed.
