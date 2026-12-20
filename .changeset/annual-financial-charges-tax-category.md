---
'@accounter/server': patch
---

Find all annual FINANCIAL charges by the tax category their generator tags them with, including
charges with no ledger, documents or transactions (issue #5103, Part 2):

- `annualFinancialCharges` now looks up each slot (revaluation, tax expenses, depreciation,
  recovery reserve, vacation reserve, bank deposits revaluation and securities fair value) by
  `charges.tax_category_id` in the owner's FINANCIAL charges, falling back from the year-filtered
  query to the owner's full FINANCIAL list for ledger-less charges matched by the year in their
  description (or a single yearless charge of that category). Editing a generated description no
  longer hides the charge.
- Removed the description-based `freeText` fallbacks for tax expenses and securities fair value.
- The bank-deposits slot is now matched by `bankDepositInterestIncomeTaxCategoryId` (the category
  its generator passes), not `bankDepositBusinessId`.
- Added unit coverage for the helper (year parsing, dated charge, legacy `business_array`,
  ledger-less years, edited descriptions, ambiguity) and the resolver (all seven charges found
  without ledger dates; dated charges still found).
