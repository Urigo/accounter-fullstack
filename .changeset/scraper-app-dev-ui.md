---
'@accounter/scraper-app': patch
---

`dev:server` now builds the UI before it starts and rebuilds it on every change. It used to serve
whatever `dist/ui` the last full build left, so after switching branches or changing the UI the page
could show an old UI.
