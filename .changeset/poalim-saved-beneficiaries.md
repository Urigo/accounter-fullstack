---
'@accounter/modern-poalim-scraper': minor
'@accounter/server': minor
'@accounter/scraper-app': minor
'@accounter/client': patch
---

The saved beneficiaries of a Poalim account's foreign transfers are scraped
(`getForeignTransferBeneficiaries`), uploaded (`uploadPoalimForeignTransferBeneficiaries`) and
kept in `poalim_foreign_transfer_beneficiaries`, each with the business it is. That business is
set by a person (`setBankTransferBeneficiaryBusiness`, listed by `bankTransferBeneficiaries`), or
by the manual automations once every assigned transfer to the beneficiary agrees on one. A
transfer to a saved beneficiary with a business gets that business as its counterparty first, as
the new `SAVED_BENEFICIARY` match reason.
