---
'@accounter/server': minor
'@accounter/client': minor
---

**A booked securities fair value charge that no longer matches the current data is now flagged.**
`annualFinancialCharges` has a new `securitiesFairValueChargeStatus` field. It compares the charge's
stored ledger with a fresh generation from the current holdings, executions and 31/12 prices, and
says which securities were added, removed or changed. It also lists the holdings that still have no
31/12 price, and other holdings that cannot be measured. In the annual audit, step 04 shows such a
charge as **Out of date** or **Incomplete** instead of done, says what changed and offers to
regenerate it. After the ledger lock it says the charge can no longer be regenerated. The
securities year-end prices screen shows the same warning, and checks the charge again after prices
are saved.
