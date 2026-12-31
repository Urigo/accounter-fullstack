---
'@accounter/server': minor
---

Form 1342 shows the year's sales and write-offs gross, in the print view and in the XLSX export:

- In the year of a sale or a write-off, the asset's row shows its cost and depreciation as if the part
  that left were still there: the full cost in columns 2 to 4, the depreciation of earlier years as it
  was at the start of the year in column 8, and the full accumulated depreciation in column 9. A sale
  no longer shows as a negative change, and it no longer gives a negative column 8 or an inflated
  claimed rate. From the next year on, the part that left is gone from the opening cost.
- The note of a partial sale or write-off gives the cost that left. An asset that was fully
  depreciated before the year it left says so.
- In a year with a sale or a write-off, a row under the grand total (the new `DISPOSED` row kind)
  gives the cost, the accumulated depreciation and the reduced cost that left the books. The grand
  total minus this row is the year-end balance.
- Cost refunds are shown as before. A year without a sale or a write-off prints exactly as before.
