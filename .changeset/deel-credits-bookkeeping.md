---
'@accounter/server': minor
'@accounter/client': minor
---

Deel sync: book prepaid credits and Deel-granted credits as misc expenses.

- Provider integrations can set the tax categories their document sync books to: new nullable
  `provider_credentials.prepaid_credits_tax_category_id` and `fees_tax_category_id` columns,
  exposed on `providerCredentials` and set with the new `setProviderTaxCategories` mutation (`null`
  clears a category, an omitted one is kept). A category must belong to the workspace. Both start
  empty, and nothing is booked while a category is unset. The Deel card in the integration settings
  shows them and sets them in a new "Bookkeeping accounts" dialog.
- A new prepaid credits purchase (a Deel invoice whose breakdown contract type is
  `prepaid_billing`, recorded as an `OTHER` document) books its total from the Deel business to the
  prepaid credits category, dated on the tenant's day of the payment. Only a paid invoice, paid in
  its own currency, is booked.
- A credits purchase an earlier sync recorded before it was paid has an `INVOICE` document, made
  before the payment breakdown told it apart. When its payment is recorded and the document is
  still an `INVOICE`, the document becomes an `OTHER` document and the purchase is booked, in the
  same transaction. With nothing to book (the prepaid credits category unset, or Deel's data does
  not allow it), the document stays an `INVOICE`, so the purchase does not leave the books. A
  document of any other type was changed by hand and is left as it is, with nothing booked.
- On the charge of a new payment receipt, the prepaid credits it used
  (`prepaid_billing_credits_used`) are booked from the prepaid credits category to the Deel
  business, and the Deel-granted credits it used (`deel_granted_credits_used`) from the fees
  category to the Deel business, in the payment currency. Prepaid credits held in another currency
  than the payment's are not booked.
- Entries are written in the same transaction as the invoice or charge they belong to, and only for
  what the sync records for the first time or, for a credits purchase, records the payment of:
  charges recorded by an earlier sync are not back-filled. An entry the charge already holds (same
  sides, amount and description) is not booked again.
- What the categories ask for but cannot be booked from Deel's data, and a credits purchase kept as
  an invoice or whose document was changed by hand, is listed in the Deel step of the manual
  automations run, which then completes with errors, for a person to book by hand.
- Deposits and credit notes stay manual. Deel's payment breakdowns have no contract type for
  deposits, and the billing type on invoices is not in Deel's docs; only the line item types of a
  single invoice (`GET /invoices/{id}`) name deposits, and the sync does not read them. The sync
  also does not read which invoice a credit note credits, nor where its refund went, although Deel's
  credit documents name the invoice they credit and a refund statement names where the refund went.
