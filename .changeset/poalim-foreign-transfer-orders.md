---
'@accounter/modern-poalim-scraper': minor
'@accounter/server': minor
'@accounter/scraper-app': minor
'@accounter/client': minor
---

Outgoing Poalim foreign transfers now get their counterparty from the bank's transfer order. The
scraper fetches the account's foreign-trade orders and their details (`getForeignTransferOrders`,
`getForeignTransferOrder`), and the scraper app uploads them after the SWIFT step with the new
`uploadPoalimForeignTransferOrders` mutation. The server keeps them in
`poalim_foreign_transfer_orders` and links each executed order to the transaction of its statement
row (same account, amount and currency, and the order's event serial ending in the row's reference).

With an order linked, the transaction exposes it as `Transaction.transferOrder`, and the business
suggestion names the beneficiary's business: by an earlier transfer to the same IBAN or saved
beneficiary, then by name, then by suggestion phrase. A small transfer with an order is no longer
taken for a bank fee. Two new manual automation steps assign those counterparties in bulk and fill a
business's empty address, city, zip code and country from the order that paid it.
