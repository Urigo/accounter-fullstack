---
'@accounter/scraper-app': minor
'@accounter/modern-poalim-scraper': minor
'@accounter/server': patch
---

A scrape run takes less time.

- Different banks are scraped at the same time (up to four); one bank's sources still run one
  after another. This is the new default of the "Scrape different banks at the same time" setting.
- Bank Hapoalim boots its trading app (securities info and every page of executions) once per
  scrape instead of once per request, reads an account's endpoints at the same time, and fetches
  SWIFT and transfer-order details four at a time. Its OTP form gets 1.5 seconds, not 5, to
  submit itself before Enter is pressed.
- The card companies no longer pause before their first month, and pause 0.8–1.8 seconds instead
  of 2–5 between months. Isracard and Amex wait at most 5 seconds, not 15, for the login page to
  go quiet.
- Isracard, Amex, Cal and Discount upload each month as soon as it is read and checked, while
  the next month is read, instead of all months after the last. Uploads still go one at a time,
  in order; a failed upload ends the scrape at the next month.
- Every task shows how long it took.
- The Isracard and Amex uploads read only the stored rows of the billing dates they carry, not a
  card's whole history, and new indexes serve the lookups the Poalim insert triggers make for
  every conversion and SWIFT row.
