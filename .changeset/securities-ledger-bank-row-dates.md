---
'@accounter/server': patch
---

Foreign securities ledger: the record of a bank row keeps the row's own dates — its event date as
the invoice date and its debit date as the value date — also when the action behind it is booked on
another day through the clearing account. A dividend is booked on its trade date, the day the bank
credits the account, rather than its payment date, and the reversal of a cancelled dividend or
interest payment is booked on the day of the payment it cancels.
