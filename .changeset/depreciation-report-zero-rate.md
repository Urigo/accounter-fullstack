---
'@accounter/server': patch
---

Show assets in 0% depreciation categories on the depreciation report (#5250):

- `computeDepreciationReport` now includes categories whose rate is 0% (assets that are not
  depreciated, such as trademarks) instead of filtering them out. Assets in 0% categories appear
  with their cost and report-year movements, zero yearly/accumulated depreciation, and net value
  equal to cost; the report totals include their cost/net value and zero depreciation.
- `calculateDepreciation` already guards 0% rates (no end date, zero amounts, no NaN/Infinity);
  the new report test verifies the rendered rows.
- Form 1342 (`buildRows`) still lists only depreciable categories (rate > 0) and its grand total
  and `totalYearDepreciation` are now summed from the printed categories, so non-depreciable
  assets stay off the form and out of its totals.
