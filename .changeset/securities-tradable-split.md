---
'@accounter/server': minor
'@accounter/client': minor
---

Split securities holdings into tradable (סחירים) and non-tradable (לא סחירים) tax categories. Each
security has a new `isTradable` flag (default: tradable), set from a switch on its business page or
with the `updateSecurityBusinessTradability` mutation. A securities financial account now keeps a
non-tradable tax category per currency next to its usual one (`CurrencyTaxCategory.nonTradableTaxCategory`,
edited in the account dialog), and the securities ledger books a non-tradable security's buys,
sales and stock dividends under it. Set the account's non-tradable categories before marking a
security non-tradable, and regenerate the ledger of its charges after changing the flag.
