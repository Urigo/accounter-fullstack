---
'@accounter/server': minor
'@accounter/client': minor
'@accounter/scraper-app': minor
'@accounter/modern-poalim-scraper': patch
---

Highlights what matters among the rows the banks send again with different values, and reports every change.

- A value date restated on a row whose charge already has a ledger, or that falls on or before the
  ledger lock, is listed first in the scraper app, and shown on the charge
  (`ChargeMetadata.bankValueDateRestatements`) until the ledger is regenerated or the note is
  dismissed (`dismissBankValueDateRestatement`).
- `Transaction.swiftStatus` gives the bank's status of the SWIFT transfer a transaction came from,
  shown as a badge in the transactions table; the charges filter `withIncompleteTransfers` keeps
  charges with a transfer that is not done.
- Cal, Max, Discount, Bank Leumi and Poalim saved-beneficiary uploads report what the bank changed in
  a row it sent before (`changedTransactions`), as the other uploads do. They reported nothing.
- The SWIFT scraper accepts status `1C` (cancelled by the sender).
