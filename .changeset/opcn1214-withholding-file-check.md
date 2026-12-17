---
'@accounter/opcn1214-generator': minor
---

Export `withholdingFileNumberProblem`, which checks a withholding file number (תיק ניכויים,
1000@225) on its own by the rules a report applies to it: `'format'` when it is not 9 digits
starting with 9 (`main.withholdingFile.format`), `'checkDigit'` when its check digit fails
(`field.checkDigit`), `null` when it is valid. `main.withholdingFile.format` now uses the same
pattern.
