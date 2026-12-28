---
'@accounter/server': minor
'@accounter/client': patch
---

**The annual financial statements have settings, per business and year.** This is the storage the
statements (דוחות כספיים) will be built from; no statement is computed yet. See
`docs/financial-statements/spec.md`.

- A new table, `financial_statements`, holds one row per business and year: the settings and, later,
  the finalized copy of the document.
- `financialStatementsSettings(year, ownerId)` returns the year's settings, the earlier year a new
  year would copy them from, and the dynamic report templates the statements are built from (the
  ones the settings name, else annual audit step 9, else step 5).
- `saveFinancialStatementsSettings` validates the settings and stores them. A key used twice, or one
  that points at a row or note that does not exist or is of the wrong kind, is refused with a
  sentence that names it.
- `initializeFinancialStatementsSettings` starts a year: from another year's settings, with the
  notes to review again and the year's own dates and overrides cleared, or from the usual layout of
  a small Israeli company. It then links each row to the template heading of the same name, where
  exactly one heading has it.

Both mutations are open to AI agents. The new messages have their Hebrew.
