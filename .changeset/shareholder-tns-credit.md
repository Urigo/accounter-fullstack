---
'@accounter/server': patch
---

Fix `creditShareholdersBusinessTripTravelAndSubsistence`:

- Read the summary row's `taxableForeignCurrency` and `maxTaxableForeignCurrency` into correctly named variables so the unused ceiling is computed from the right fields.
- Treat stored (negative) expense amounts as money spent when subtracting what a shareholder already paid, instead of adding them to their allowance.
- Skip shareholders already at their personal ceiling (`>=`) and filter out non-positive amounts, so a repeated run after a full credit no longer creates zero-amount expenses and charges.
