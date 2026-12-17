---
'@accounter/server': patch
'@accounter/client': patch
---

A charge made only of fee transactions (a fee charged and refunded, or a lone fee) whose type is not
set now offers, in its expanded details, a one-click fix: book it as a common charge on the general
fees tax category and regenerate its ledger, which clears its missing counterparty and documents.
The server exposes the suggestion as `Charge.generalFeesSuggestion`.
