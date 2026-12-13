---
'@accounter/shaam6111-generator': minor
---

Add a `@accounter/shaam6111-generator/code-names` entry point exporting `BALANCE_SHEET_CODE_NAMES`,
`PROFIT_LOSS_CODE_NAMES` and `TAX_ADJUSTMENT_CODE_NAMES` without the generators, parsers or
`iconv-lite`, so browser code can use the code lists.
