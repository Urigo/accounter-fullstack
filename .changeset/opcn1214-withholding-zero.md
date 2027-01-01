---
'@accounter/opcn1214-generator': patch
---

Treat an all-zero withholding file number (1000@225, such as `'0'` or `'000000000'`) as absent in
`main.withholdingFile.format`, matching what the decoder reads back from the file. Generating a
report without a deductions file is no longer blocked by a phantom format error.
