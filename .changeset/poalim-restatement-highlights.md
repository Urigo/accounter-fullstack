---
'@accounter/server': minor
'@accounter/client': minor
'@accounter/scraper-app': minor
'@accounter/modern-poalim-scraper': patch
---

Highlights what matters among the rows Bank Hapoalim sends again with different values.

- A value date restated on a row whose charge already has a ledger, or that falls on or before the
  ledger lock, is listed first in the scraper app, and shown on the charge
  (`ChargeMetadata.bankValueDateRestatements`) until the ledger is regenerated or the note is
  dismissed (`dismissBankValueDateRestatement`).
- `Transaction.swiftStatus` gives the bank's status of the SWIFT transfer a transaction came from,
  shown as a badge in the transactions table; the charges filter `withIncompleteTransfers` keeps
  charges with a transfer that is not done.
- A change of a SWIFT transfer's data origin code, or of a security's sub-type to one it had before,
  is no longer reported.
- The SWIFT scraper accepts status `1C` (cancelled by the sender).
