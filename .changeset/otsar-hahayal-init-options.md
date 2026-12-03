---
'@accounter/modern-poalim-scraper': minor
'@accounter/scraper-app': patch
---

The Otsar Hahayal scraper now follows the `headless` and `userAgent` settings passed to `init()`,
like the other scrapers do; the user agent is applied to its browser context. It now runs headless
by default instead of opening a visible browser, and an explicit `headless` option on `otsarHahayal`
still takes precedence. The scraper app no longer repeats `headless` in the Otsar Hahayal options.
