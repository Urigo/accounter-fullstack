---
'@accounter/server': patch
---

An accumulated depreciation account per depreciation category (asset group), so that form 6111 and
the financial statements can report accumulated depreciation per group:

- `setDepreciationCategoryAccount` saves, for the request's business, the account a category's
  accumulated depreciation is booked to from a tax year on; `removeDepreciationCategoryAccount`
  removes a row and `depreciationCategoryAccounts` lists them. A change is written to the audit
  log. The mutations are not open to AI agents.
- From that year, the yearly depreciation charge credits each account with the depreciation of its
  categories, and a sale, write-off or cost refund debits the account of the asset's category. The
  expense debits and the year's total do not change, and the credits add up to them to the agora.
- Nothing changes until a business saves a row: a category without one, and every year before a
  row starts, is booked to the one accumulated depreciation account of the admin context as
  before.
- A row cannot be saved, changed or removed while the ledger lock reaches into its first year, so
  locked years generate exactly what is stored.
- Saving a row moves no balance. The accumulated depreciation of earlier years stays on the old
  account until a reclassification entry moves it, and a manual entry that already moves a group's
  share in a year the row covers has to be removed when that year is regenerated, or the share is
  counted twice.
