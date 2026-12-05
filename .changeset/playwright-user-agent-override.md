---
'@accounter/modern-poalim-scraper': patch
---

The Otsar Hahayal scraper now presents a Chrome-on-Windows user agent with matching client hints,
instead of the headless browser's own; this is the same disguise the other scrapers already use, and
a user agent passed to `init()` is rewritten the same way. The Puppeteer user-agent override used by
Amex and Isracard no longer relies on Puppeteer's private API, and it now warns instead of throwing
if it cannot read the browser's user agent. It also no longer sends an `acceptLanguage` field the
browser ignored.
