---
'@accounter/server': patch
'@accounter/client': patch
---

Reading data no longer finalizes a month's payroll.

A salary charge with no salary records gets the payroll of its month when that payroll pays exactly
what the charge paid. Queries generate ledgers too, to compare them with the stored ones, so opening
a list or a report could finalize the month. Now only a ledger that is stored does it
(`regenerateLedgerRecords`, or a charge's first ledger). A read shows the same ledger, from the
calculated payslips, and stores nothing.

The business owner or the accountant attaches the payroll this way, in the app. For an AI agent,
`regenerateLedgerRecords` on such a charge answers that the payroll is ready for one of them and
stores nothing. The charge page now says that generating the ledger finalizes the month.

Two requests that store the ledger of such a charge at the same time both generate it with the
salaries and the refunds: the later one could store it without them.
