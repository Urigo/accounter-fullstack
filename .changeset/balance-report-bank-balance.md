---
'@accounter/client': minor
'@accounter/server': minor
---

Balance report: shows what the bank accounts really held at the end of each period, as the banks reported it, in place of a running sum that started from zero. An open period explains how the balance changed. The API has it as `BalanceReportPeriod.bankBalance` and `BalanceReport.openingBankBalance`. `financialAccountBalances` now includes Payoneer.
