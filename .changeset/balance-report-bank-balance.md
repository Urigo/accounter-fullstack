---
'@accounter/client': minor
'@accounter/server': minor
---

Balance report: shows what the bank accounts really held at the end of each period, as the banks reported it, in place of a running sum that started from zero. With several bank accounts, it also shows how the balance splits between them: in the tile, in a chart of its own and in each open period. An open period explains how the balance changed. The API has it as `BalanceReportPeriod.bankBalance` and `BalanceReport.openingBankBalance`, each with its `accounts`. `financialAccountBalances` now includes Payoneer.
