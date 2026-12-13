---
'@accounter/server': patch
---

The `ACCOUNT_NOT_SET_UP` error a scraper upload is refused with now also carries `accountType`
(the `financial_accounts.type` to create the missing accounts as) and `businessId` (the API key's
business). With them, the scraper can link straight to Accounter's "New Account" form, prefilled.
