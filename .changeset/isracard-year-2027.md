---
'@accounter/modern-poalim-scraper': patch
'@accounter/scraper-app': patch
---

Isracard and Amex accept statements of any year. The schema only allowed 2010–2026, so the January
2027 statement, which lists December's purchases, failed validation. scraper-app now reports a month
that fails validation or comes back empty as a month error, instead of skipping it without a word.
