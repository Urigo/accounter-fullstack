---
'@accounter/client': patch
---

The charge's Bank Deposit tab now pre-fills the name of a new deposit as
`{currency}-{date} ({accountNumber})` (e.g. `ILS-2026-01-01 (123456)`), from the charge's
transactions: their currency, the earliest debit date and the account number.
