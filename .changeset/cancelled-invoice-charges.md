---
'@accounter/server': patch
---

An invoice cancelled by its credit note, with no transaction and no misc expense, no longer fails
its ledger or shows as missing a transaction.

- **Ledger:** when the two documents carry different exchange rates, the exchange-rate record that
  closes the counterparty is dated on the latest document, since there is no payment to date it.
  The difference goes to income exchange rates when the invoice billed a customer, and to exchange
  rates when it billed us. Before, generating the ledger failed.
- **Validation:** a charge with no transactions is settled when its counterparty nets to zero in
  its ledger, whether a misc expense or a credit note settled it.
