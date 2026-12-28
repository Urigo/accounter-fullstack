---
'@accounter/server': patch
'@accounter/client': patch
---

Form 6111 lines 120 (book depreciation) and 130 (tax depreciation) now follow the books: the year's
ledger total of the business's depreciation expense tax categories (R&D, general and management,
marketing), where they were the depreciation report's total for the year. Line 130 still equals line
120, so taxable income does not change. The depreciation report itself is unchanged, and a business
with no depreciation expense category configured keeps the depreciation report's figure.

- The report warns, with both figures, when the ledger total and the depreciation report differ for
  the year: a catch-up of another year, a charge not booked in full, or depreciation booked to
  another account. It also warns when the depreciation report has an amount for a type of asset
  whose expense category is not set.
- A negative ledger total is reported as 0 on both lines, with a warning that names it.
- A manual amount on line 120 alone is enough: line 130 follows it. A manual amount on line 130
  still stands on its own, and the report then warns by how much taxable income moved.
- The three depreciation expense categories join the admin settings that cannot be replaced while
  a locked year has ledger records on them, since form 6111 of that year now reads them.
