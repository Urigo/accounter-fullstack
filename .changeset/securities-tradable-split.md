---
'@accounter/server': minor
'@accounter/client': minor
---

Split securities holdings into tradable (סחירים) and non-tradable (לא סחירים). Each security has a
new `isTradable` flag (default: tradable), set from a switch on its business page or with the
`updateSecurityBusinessTradability` mutation. The securities ledger books a non-tradable security's
buys, sales and stock dividends to the `foreign_securities_non_tradable` financial account, whose
per-currency tax categories are separate from the tradable `foreign_securities` ones. Create that
account (type `FOREIGN_SECURITIES`) before marking a security non-tradable, and regenerate the
ledger of its charges after changing the flag.
