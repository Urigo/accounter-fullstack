---
'@accounter/server': patch
---

The yearly ledger report (כרטסת) no longer gives a card to an account whose opening balance is a
rounding remainder under one agora and that has no movement in the year: such a card showed an
opening of 0.00 or -0.01 and nothing else. A card always opens at the account's exact balance, a
remainder included, so its running and closing balances agree with the trial balance; before, an
account with a remainder under half an agora and movements in the year opened at zero.
