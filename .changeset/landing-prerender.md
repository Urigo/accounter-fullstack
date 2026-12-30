---
'@accounter/client': patch
---

The landing page is served with its text already in the HTML, in Hebrew at `/` and in English at
`/en`, so crawlers that do not run scripts can read it and visitors see it before the app has loaded.
The app's screens are served from a page of their own that asks not to be indexed, and an address that
does not exist answers 404.
