---
'@accounter/server': minor
'@accounter/client': patch
---

Securities: a correction of the tax withheld on a dividend or interest payment (the bank cancels
the payment and pays it again, both posted on one day under the original payment's trade date) is
now gathered into one charge. A new manual automation step, `MERGE_DIVIDEND_CORRECTION_CHARGES`,
puts the cancellation, the re-payment and the commission movements of both (the refund and the new
commission) into one charge and flags the refund as a fee. A correction once merged into the
original payment's charge is moved out of it, into a new charge when there is none to keep; a
correction whose charges hold anything else is reported, not changed. Pairing a cancelled dividend
now takes the payment posted before it over the one posted with it, so the original is the one
cancelled and the re-payment stands. In such a charge the ledger prices the cancellation at the
re-payment's rate with no error, so the income cancels out and what is left is the change in the
tax withheld. The manual automations page shows the new step, and its "charges merged" summary now
also counts the bank transfer fee merges. See `docs/operations/securities-withholding-corrections.md`.
