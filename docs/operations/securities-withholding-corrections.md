# Securities: corrections of the tax withheld on a dividend

A bank sometimes corrects the tax it withheld on a dividend or bond interest payment after paying
it, for example to the treaty rate. It cancels the original payment and pays it again with the new
withholding, both on one posting date, often months after the original. Each of the two comes with a
commission movement: the commission of the cancelled payment is refunded, and a new one is charged.
They net to zero.

## The rule

The correction stays where the bank booked it, on the posting date. **The cancellation, the
re-payment and both commission movements go into one charge.** There the income cancels out (same
day, same rate), and what is left is the change in the tax withheld and the cash.

Example (synthetic numbers): a $1,000 dividend was paid at 30% withholding ($700). On the posting
date the bank cancels it (−$700, ₪10 commission refunded) and pays it again at 25% ($750, ₪10
commission). The charge books income −$1,000 and +$1,000, withholding −$300 and +$250, and the bank
+$50: a $50 refund of withholding tax.

"The same payment" is the same security and portfolio account, the same trade type, the same gross
amount and the same posting (trade) date, the cancellation flagged as one (`is_cancel_transaction`).

## What does it

- **Manual automations**, step `MERGE_DIVIDEND_CORRECTION_CHARGES`, after the merge by reference and
  the other fix-ups (so a failure in it skips only the Deel steps). For each correction posted after
  the ledger lock, it finds the bank transactions of the cancellation and the re-payment (the same
  pairing the ledger uses) and the commission movements the bank keys to the security on that day,
  and merges their charges into the re-payment's
  (`packages/server/src/modules/manual-automations/helpers/merge-dividend-correction-charges.helper.ts`).
- **Ledger generation** needs no change for it: it prices a cancellation at the rate of the latest
  payment of the same dividend on or before it (`findCancelledPayment`), and in such a charge that
  is the re-payment. The income reversal and the re-payment's income share one rate and cancel out,
  with no error. A cancellation with no payment of its dividend beside it still reports that the
  dividend it cancels is not in the charge.
- **Commission validation** counts the refund and the new commission together, so the charge
  validates.

The step leaves a correction alone, and says why, when:

- the bank transaction of the cancellation or of the re-payment is not found (scrape the securities
  transactions of the account for that day);
- one of its charges also holds another correction;
- one of its charges also holds anything else, such as an older charge where the correction was
  merged into the original dividend's charge.

## Splitting an older merged charge

Before this rule, a correction was sometimes merged into the charge of the dividend it corrects.
Those charges are split by hand, once:

1. Open the charge that holds the original dividend and the correction.
2. Unlink the cancellation's transaction, and the refund of its commission, from it: each moves to a
   charge of its own ("Transaction unlinked from charge"). Do the same for the re-payment and its
   new commission, if they are in that charge too. The original dividend and its own commission
   stay.
3. Run the manual automations. `MERGE_DIVIDEND_CORRECTION_CHARGES` gathers the cancellation, the
   re-payment and both commission movements into one charge.
4. Regenerate the ledger of the original dividend's charge and of the correction's charge.

A charge on or before the ledger lock is not changed by the step; split and merge those only if the
period is reopened.
