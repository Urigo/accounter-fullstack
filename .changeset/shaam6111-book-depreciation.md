---
'@accounter/server': patch
'@accounter/client': patch
---

Form 6111 lines 120 (book depreciation) and 130 (tax depreciation) now follow the books: the year's
ledger total of the business's depreciation expense tax categories (R&D, general and management,
marketing), where they were the depreciation report's total for the year. The two differ when
depreciation of another year is booked in the year, for example a catch-up of the year before, and
the report then warns with both figures. Line 130 still equals line 120, so taxable income does not
change. The depreciation report itself is unchanged, and a business with no depreciation expense
category configured keeps the depreciation report's figure.
