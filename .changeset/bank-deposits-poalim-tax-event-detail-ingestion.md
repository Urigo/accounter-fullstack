---
'@accounter/server': patch
---

Bank deposits: `poalim_deposit_tax_events` gets the event-detail columns (product id, bank
reference, principal, currency and exchange rate, interest in the deposit currency, tax rate,
exemption and amounts collected), and `uploadPoalimDepositTaxEvents` accepts an optional `detail`
per event. A detail replaces the stored one as a whole; an upload without one keeps it.
