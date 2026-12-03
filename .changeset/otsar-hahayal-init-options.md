---
'@accounter/modern-poalim-scraper': minor
'@accounter/scraper-app': patch
---

The Otsar Hahayal scraper now follows the `headless` and `userAgent` settings passed to `init()`,
like the other scrapers do; the user agent is applied to its browser context. Callers of `init()`
that don't set `headless` on `otsarHahayal` now get a headless browser by default instead of a
visible one. Set `headless` on `init()`: the `headless` option on `otsarHahayal` is deprecated, but
an explicit value there still takes precedence. If startup or login fails, `otsarHahayal` now closes
its browser and clears its 5-minute timer. The scraper app no longer repeats `headless` in the
Otsar Hahayal options, and closes the browser when Otsar Hahayal login fails.
