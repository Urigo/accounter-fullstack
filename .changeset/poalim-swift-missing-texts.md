---
'@accounter/server': patch
---

Re-scraped Poalim SWIFT transfers get the message texts Accounter has none of: the sender, the
beneficiary, the payment text and the others whose columns are newer than the transfer's row. Until
now a missing payment text was reported as changed on every scrape and never saved. A text that is
already stored is never replaced.
