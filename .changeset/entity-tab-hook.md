---
'@accounter/client': patch
---

Extract the detail-page tab state into a shared `useEntityTab` hook. The business page now falls
back to the Contact tab for an unknown or unavailable `?tab=` value, and switching tabs keeps the
other search params.
