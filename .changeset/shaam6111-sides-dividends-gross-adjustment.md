---
'@accounter/server': patch
---

SHAAM 6111 report, closer to how the accountant prepares it:

- Balance sheet: an account whose balance falls on the other side of its line moves to the paired
  line (an overdrawn bank to 9110, a supplier paid ahead to 7410, a net tax liability to 9340, and
  so on), per account before summing, so lines no longer net across sides or go negative.
- Tax adjustment: items are reported gross, every addition in 190 (R&D expenses of the books,
  excess expenses) and every deduction in 200 (the section 20A R&D deduction, linkage, securities
  gains). 110 stays empty; 370, 400 and 500 are unchanged.
- Line 585 (dividends distributed) is filled from the admin context's dividend category, which
  counts as retained earnings (9980) when it has no IRS code of its own.
- The header's business description comes from the year's form 1214 profile instead of a fixed
  text, with a warning when it is missing.
