---
'@accounter/opcn1214-generator': patch
---

Compare monetary values in hundredths (as written to the file) across the opcn1214 validation rules:
improvement accumulated depreciation vs expense, zero/positive amount checks, and the negative-sign
check for scaled fields. Float residue such as `14.46 + 49.59 + 35.95` or `-1e-14` no longer flips
a rule result for a value that is written as an exact hundredth or as zero.
