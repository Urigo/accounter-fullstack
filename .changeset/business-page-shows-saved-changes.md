---
'@accounter/client': patch
---

The business page now shows changes right after they are saved: it re-runs the route's loader
instead of refetching a query the screen never rendered. Switching tabs no longer re-fetches the
business, because the route skips reloading when only the `?tab=` search parameter changes
(`shouldRevalidateEntityScreen`).
