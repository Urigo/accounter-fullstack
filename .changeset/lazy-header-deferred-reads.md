---
'@accounter/client': patch
---

The header and sidebar load on their own instead of with the app's first download, which shrinks
it by about 15%. Their counts and badges (missing info, sync status, open issues, agent feedback,
memberships) are read only once the page's own requests are done.
