---
'@accounter/server': minor
'@accounter/client': minor
'@accounter-helper/migrations': patch
---

Handle Payoneer money that arrives as open charges:

- A Payoneer withdrawal and the bank deposit it arrived as are recognised as one transfer. Each side
  gets the other account's business as its suggested counterparty, and the charge with the other side
  is listed first among the charge's matches, to merge with.
- An incoming payment whose text names an invoice you issued, of the same amount and currency, gets
  that invoice's customer as its suggested counterparty.
- The manual automations do both when there is no doubt: a withdrawal and a deposit that fit each
  other only and agree to the cent, the bank's fee included, are merged with both counterparties set,
  and a payment is merged into the charge of the one invoice it names. When several transfers of one
  amount fit, only their counterparties are set, and the run says which are left to merge by hand.
- Two equal Poalim transfers of one day now get one SWIFT fee each, instead of both fees landing in
  the same charge.
