---
'@accounter/client': patch
---

Fix `SelectWithSearch` search ranking and scroll reset: use the shared `rankOptions` ordering
(prefix and word-start matches first, ties in data order) and scroll the result list back to the top
when the search changes.
