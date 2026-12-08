---
'@accounter/server': minor
'@accounter/client': minor
---

Split securities holdings into two groups, Marketable and Long-Term Investments, each with its own
tax categories. Each security has a group (`isTradable`: Marketable when true, the default), set
from its business page or with the `updateSecurityBusinessTradability` mutation. A securities
financial account now keeps a Long-Term Investments tax category per currency next to its usual
(Marketable) one (`CurrencyTaxCategory.nonTradableTaxCategory`, edited in the account dialog), and
the securities ledger books a Long-Term Investments security's buys, sales and stock dividends under
it. A missing one gets a quick-fix button in the charge's errors. Set the account's Long-Term
Investments categories before moving a security there, and regenerate the ledger of its charges
after changing its group.
