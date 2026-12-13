---
'@accounter/scraper-app': minor
---

An Otsar Hahayal scrape now asks before it rewrites transactions the bank restated. When the upload
finds Visa deals the bank rewrote (new date, full name, notes), the task pauses and its row lists
each change with an Update/Skip choice, set to update. "Apply" updates the chosen ones and "Skip
all" leaves every one as it is. A skipped change, or one left unanswered for 15 minutes or when the
window closes, is offered again on the next scrape.
