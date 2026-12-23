---
'@accounter/server': patch
'@accounter/client': patch
---

A securities action whose event date is not the day the bank moved its cash is booked in two steps,
through a new securities clearing account (חשבון מעבר):

- On the event date (trade, redemption or payment date, or a date corrected by hand), at that day's
  rate: the securities, income or withheld-tax lines against the clearing account. A sale or
  redemption revaluation is booked on the same date.
- On the bank's date, at the bank row's own rate: the bank against the clearing account, for what
  the bank moved.
- Also on the bank's date: an exchange-difference entry to the general exchange rate account
  (`exchangeRateTaxCategoryId`), for what the rate moved in between, so the clearing account nets
  out.

An action whose cash moved on its event date keeps its single entry, and a trade in the local
currency is split by its dates with no exchange-difference entry. A cancelled buy is booked on the
date of the buy it cancels, so the two still net out there. A cancelled dividend or interest
payment, a dividend in kind and the bank's separate fee rows are booked as before.

The clearing account is a new securities tax category, `FOREIGN_SECURITIES_CLEARING` ("Foreign
securities clearing account"), set under the business's securities settings. Until it is set, a
charge that needs it keeps its single entry and is flagged with the missing category. Existing
ledgers are not changed until they are regenerated.
