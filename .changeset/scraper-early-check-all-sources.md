---
'@accounter/scraper-app': minor
---

Every source now checks its accounts as soon as it finds them, instead of after reading every
month of every account, and pauses there when one needs approving: Otsar HaHayal as it lists each
kind of account (and skips ignored ones), Poalim before reading, Cal before signing in when its
card digits are set, Isracard, Amex and Discount after the first month, Payoneer right after
signing in, and Max after its single read.
