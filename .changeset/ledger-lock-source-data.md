---
'@accounter/server': patch
---

Lock source data in a closed period (#5742, bug 4): a document or transaction dated on or before its owner's ledger lock can no longer be edited, deleted, re-dated or OCR-filled, since that would change the locked period's VAT report and 1214 inputs while the ledger stays frozen. A central `assertSourceChangeUnlocked` helper reads the record owner's lock and checks both old and new dates (`date`, `vat_report_date_override`; `event_date`, effective debit date and new `debitDate`) and refuses with `LedgerLockError`; reopening the ledger allows the change again.
