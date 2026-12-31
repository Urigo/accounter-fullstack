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

"The same payment" is the same security and portfolio account, the same trade type and the same
gross amount, the cancellation flagged as one (`is_cancel_transaction`), both posted on one day.

## How the bank books it

The cancellation and the re-payment keep the original payment's **trade date and value date**. Only
the **settlement date** is the day the bank posted the correction. So the original payment, its
cancellation and its re-payment share a trade date, and the settlement date is what tells the
original (posted long before) apart from the re-payment (posted with the cancellation). The same
holds for their cash: the bank transactions are dated (event date) on the posting day and debited
(debit date) on the original day.

The commission movements are separate bank transactions in the commission currency, posted on the
posting day and keyed to the security: the refund of the cancelled payment's commission (a positive
amount, which the bank does not flag as a fee) and the new commission (a negative amount, flagged as
a fee). Each is the commission the execution reports, so a security with several corrections posted
on one day still has one refund and one charge of each amount per correction.

## What does it

- **Manual automations**, step `MERGE_DIVIDEND_CORRECTION_CHARGES`, after the merge by reference and
  the other fix-ups (so a failure in it skips only the Deel steps). For each correction posted after
  the ledger lock
  (`packages/server/src/modules/manual-automations/helpers/merge-dividend-correction-charges.helper.ts`):
  - it finds the bank transactions of the cancellation and the re-payment (the same pairing the
    ledger uses), and the refund and the new commission: in the same account, keyed to the security,
    posted on the posting day, for the commission each execution reports;
  - it flags the refund as a fee, so the ledger counts it as a commission;
  - it merges every charge that holds nothing but movements of the correction into one charge: the
    re-payment's, else the cancellation's;
  - from a charge that also holds other movements of the same security (the original payment, when
    the correction was once merged into its charge), it moves the correction's movements out, into
    the charge kept above, or into a new foreign securities charge when there is none to keep. The
    original payment and its own commission stay. The event names the charge they were moved out of:
    regenerate its ledger.
  - It re-flags every charge it changed for accountant review, all in one database transaction per
    correction, and deletes a charge the moves leave empty.
- It runs again safely: a correction already in one charge is left as it is, and commission
  movements scraped later are gathered on the next run.
- **Pairing**: of the payments a cancelled dividend could cancel, the one posted before it is taken
  over the one posted with it (`pairCancellations`), so the original is the one cancelled and the
  re-payment stands, for the ledger's cost basis and for the tax reports alike.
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
- only one of its two commission movements is found;
- one of its charges also holds anything that is not a movement of the same security or of another
  correction: move that out first;
- a charge that would be merged away, or left empty and deleted, has a locked ledger record. A date
  in the locked period is not enough (the correction's cash is debited on the original payment's
  day), and locked records may stay in the charge that is kept or in the original payment's.

## Open question

The ledger takes a foreign currency movement's value date, and the exchange rate, from its debit
date. The cash of a correction is debited on the original payment's day, so the correction's charge
is booked at that day's rate, while the commission movements are booked on the posting day. Whether
the correction should be booked on the posting day instead is for the accountant.
