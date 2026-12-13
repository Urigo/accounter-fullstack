---
'@accounter/server': patch
---

`categorizeIntoExistingBusinessTripExpense` no longer fails when `amount` is omitted: it matches the
whole transaction to the expense, as `categorizeBusinessTripExpense` does. Its errors now say what
went wrong (expense or transaction not found) instead of "Error updating charge's business trip".
