---
'@accounter/server': minor
'@accounter/client': patch
---

The year-end exchange revaluation books the currency revaluation of the foreign securities
account's tax categories (Long-Term Investments included) to a new securities tax category,
`FOREIGN_SECURITIES_EXCHANGE_REVALUATION`, instead of the general exchange revaluation one. The tax
report and the annual form leave it out of taxable income, as they do the securities fair value
charge. Until the key is set, the revaluation stays on the general tax category and the charge
reports the missing key. Existing revaluation charges need to be regenerated to apply it, once the
year is checked not to be locked. Regenerate them before the year is locked: a securities
revaluation left on the general tax category in a locked year is reversed into the new one, so the
first open year after it needs a manual check of the securities accounts' revaluation.
