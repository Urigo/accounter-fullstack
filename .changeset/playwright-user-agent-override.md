---
'@accounter/modern-poalim-scraper': patch
---

The Otsar Hahayal scraper now presents a regular desktop Chrome user agent, with matching client
hints, instead of the headless browser's own; this is the same disguise the other scrapers already
use, and it follows a user agent passed to `init()`. The Puppeteer user-agent override used by Amex
and Isracard no longer relies on Puppeteer's private API. Its behaviour is unchanged, and it still
only warns if the override fails.
