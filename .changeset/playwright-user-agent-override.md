---
'@accounter/modern-poalim-scraper': patch
---

The Otsar Hahayal scraper now presents a Chrome-on-Windows user agent with matching client hints,
instead of the headless browser's own; this is the same disguise the other scrapers already use, and
a user agent passed to `init()` is rewritten the same way.
