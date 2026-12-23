---
'@accounter/server': patch
'@accounter/client': patch
---

A capital loss on securities sales is now offset against bank deposit interest too (the admin
context's `bankDepositInterestIncomeTaxCategory`), next to the securities dividends and interest,
when that income is on a regular-rate sort code. A capital loss carried from an earlier year is used
against the tax on the same kinds of income, not on capital gains only. The offset is by tax
category: other income on the same sort codes is not offset. This changes the tax report, the tax
expenses charge and form 6111 of a year with a capital loss and deposit interest; regenerate the
ledger of that year's tax expenses charge.
