---
'@accounter/opcn1214-generator': minor
---

Stop requiring the withholding file number (תיק ניכויים, 1000@225) to be derived from the company
file number. Per the Tax Authority's form 126 file structure it is `9`, a 2-digit assessing-office
code, a 5-digit serial and a check digit, so the rule `main.withholdingFile.companyNumber` rejected
real numbers. It is replaced by `main.withholdingFile.format` (9 digits starting
with 9); the check digit is still checked by `field.checkDigit`.
