---
'@accounter/server': patch
---

What a charge is missing (counterparty, documents, transactions, description, tags, VAT, tax
category) is now defined once, in the `accounter_schema.charges_missing_info` Postgres function. The
charge page (`validateCharge`) and the All Charges missing-info filter both read it, so they can no
longer disagree, and a change to the rule is one migration.

- `validateCharge` asks the function through `ChargesProvider.getMissingInfoByChargeIdLoader`: one
  query for all the charges of a request. A charges list filtered by missing info hands over what
  it already worked out.
- Two places where the charge page could differ from the list now follow the list: it reads the
  admin context of the charge's owner, and an invoice with no exchange rate to convert it at counts
  as missing its allocation number instead of failing the validation.
- A charge whose tax category comes from its counterparty uses the counterparty the rule settles on,
  also when securities that net to zero were dropped to find it.
