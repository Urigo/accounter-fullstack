---
'@accounter/server': minor
'@accounter/client': minor
'@accounter/mcp-server': minor
---

Tax categories take a `revalueAtYearEnd` flag (`tax_categories.revalue_at_year_end`, off by
default). The year-end exchange revaluation charge (`generateRevaluationCharge`) also revalues the
foreign-currency balance of every flagged tax category of the business, in each currency it holds,
against the exchange revaluation tax category, as it does the tax categories of the financial
accounts. It is for balances held with a supplier in foreign currency, such as Deel credits and
deposits. A flagged tax category that is also an account's is revalued once, as the account's. The
flag is set on the tax category page and form, shown in the tax categories table, and accepted by
`insertTaxCategory`, `updateTaxCategory` and the MCP `accounter_create_tax_category` tool. It takes
effect when the revaluation charge's ledger is generated again.
