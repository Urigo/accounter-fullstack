---
'@accounter/server': minor
'@accounter/client': minor
---

The manual automations have a new last step, `MERGE_DEEL_PAYMENT_CHARGES`: it merges the charge of
the bank transfer that paid a Deel receipt into the charge the Deel sync filed the receipt in, which
had to be done by hand. A transfer matches a receipt when it is an outgoing bank-account transaction
to the Deel business (or one the transaction suggestions would give the Deel business), alone in a
charge with no documents, in the receipt's currency, for the receipt's total to the cent, dated up
to 7 days before or after the day the receipt was paid (a wire usually leaves the bank before Deel
marks the receipt paid). Only one-to-one matches are merged; a receipt with more than one candidate
transfer, or a transfer that fits more than one receipt, is listed in the step's errors for a
person to merge. Each merge and the accountant-approval re-flagging of the receipt's charge run in
one transaction. The Manual Automations screen shows the merges in a card of their own.
