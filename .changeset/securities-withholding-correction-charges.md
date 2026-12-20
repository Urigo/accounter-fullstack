---
'@accounter/server': minor
'@accounter/client': patch
---

Securities: a correction of the tax withheld on a dividend or interest payment (the bank cancels
the payment and pays it again on one posting date) is now gathered into one charge. A new manual
automation step, `MERGE_DIVIDEND_CORRECTION_CHARGES`, merges the cancellation, the re-payment and
the commission movements of both (the refund and the new commission) into the re-payment's charge,
and reports, without merging, a correction whose charges hold anything else. In such a charge the
ledger books the cancellation at the posting date's rate with no error, so the income cancels out
and what is left is the change in the tax withheld; a cancellation with no re-payment beside it
still reports that its dividend is not in the charge. The manual automations page shows the new
step. See `docs/operations/securities-withholding-corrections.md` for splitting older charges
where a correction was merged into the original dividend's.
