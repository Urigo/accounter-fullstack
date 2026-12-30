---
'@accounter/server': patch
'@accounter/client': patch
---

Fix the mutations that agents reported as broken or missing:

- **Business trips**: `deleteBusinessTripExpense` works for an expense paid by a transaction, runs in
  one transaction and also removes car rental details. `uncategorizePartialBusinessTripExpense`
  removes only the named transaction, and the expense with its last one. `updateBusinessTrip` now
  updates the trip (its input has a new required `id`). A fully matched fee no longer shows as
  uncategorized, and the errors of the trip summary name the expense they are about.
- **Contracts**: `createContract` works without `operationsLimit`, and deactivates the contracts it
  replaces in the same transaction.
- **Agents** can now undo the categorization of a trip expense, edit a trip and set whether a security
  is tradable, and the new catalog operation `businessTripOpenItems` lists what a trip still misses.
