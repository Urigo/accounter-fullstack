---
'@accounter/client': patch
'@accounter/server': patch
---

Charges with a missing counterparty show the suggested one, when the suggestions for their
transactions agree on a business. Accepting it sets that counterparty on the transactions. The
suggestion is part of the row's deferred data, so the rows show before it is worked out. A suggested
description now looks like a suggested tag: dashed, light yellow. A conversion charge is suggested
the business's `conversion` tag as well as its description.

The manual automations gain a step that merges each charge that holds only a SWIFT fee into the
charge of its transfer: the one charge, within three days and in the same currency, with a Poalim
transaction of the SWIFT's amount (before or after the fee), the payee's name settling a tie. A
SWIFT fee with no single such transfer is left as it is.
