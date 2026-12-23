---
'@accounter/server': patch
---

Delete a charge in one transaction. `deleteCharge`, `mergeCharges` and the cleanup of a charge a
move left empty now clear the charge's tags, business trip link, ledger records, spread, unbalanced
businesses, balance cancellations and bank deposit link, and delete the charge itself, inside one
database transaction. When any step fails (for example, a row elsewhere still references the
charge), the charge and all its records stay exactly as they were. `mergeCharges` also re-points
the merged charges' records and applies the base charge's field changes in that same transaction.
