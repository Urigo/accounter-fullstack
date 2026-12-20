---
'@accounter/server': minor
'@accounter/client': patch
---

VAT monthly report:

- `chargesType` works as described: INCOME keeps only the income list, EXPENSE only the expenses
  list (it was inverted).
- New `vatPayments`: the owner's payments to or refunds from the VAT authority for the month,
  found by a description that names the month.
- `VatReportRecord.document`; `chargeId`, `documentId` and `chargeAccountantStatus` are deprecated
  in favour of `charge` and `document`.
- `otherCharges` and `otherChargeGroups` replace `differentMonthDoc` and `differentMonthDocGroups`,
  which are deprecated.
- The report shows what was paid for the month beside its total, and the previous month on request;
  a charge opens in a side panel over the report; income and expenses share one table; and the
  other-charge groups and their counts are read again after an approval edit.
